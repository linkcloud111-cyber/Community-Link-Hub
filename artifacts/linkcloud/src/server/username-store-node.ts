import { getFirestore } from "firebase-admin/firestore";
import type { App } from "firebase-admin/app";
import type { UsernameRegistryEntry, UsernameStoreAdapter } from "./username-core";

export function createNodeUsernameStore(app: App): UsernameStoreAdapter {
  const db = getFirestore(app);

  return {
    async tryReserve(username: string, entry: UsernameRegistryEntry): Promise<"reserved" | "exists"> {
      const ref = db.collection("usernameRegistry").doc(username);
      try {
        await ref.create(entry);
        return "reserved";
      } catch (err: any) {
        const code = err?.code;
        const msg = String(err?.message || "");
        if (
          code === 6 ||
          code === "already-exists" ||
          code === 9 ||
          code === "failed-precondition" ||
          msg.includes("ALREADY_EXISTS") ||
          msg.includes("FAILED_PRECONDITION") ||
          msg.includes("already exists")
        ) {
          return "exists";
        }
        throw err;
      }
    },

    async getRegistry(username: string): Promise<UsernameRegistryEntry | null> {
      const snap = await db.collection("usernameRegistry").doc(username).get();
      if (!snap.exists) return null;
      return snap.data() as UsernameRegistryEntry;
    },

    async updateRegistry(username: string, patch: Partial<UsernameRegistryEntry>): Promise<void> {
      await db.collection("usernameRegistry").doc(username).set(patch, { merge: true });
    },

    async deleteRegistry(username: string): Promise<void> {
      await db.collection("usernameRegistry").doc(username).delete();
    },

    async getUser(uid: string): Promise<Record<string, any> | null> {
      const snap = await db.collection("users").doc(uid).get();
      if (!snap.exists) return null;
      return { id: snap.id, ...(snap.data() || {}) };
    },

    async updateUser(uid: string, patch: Record<string, any>): Promise<void> {
      await db.collection("users").doc(uid).set(patch, { merge: true });
    },

    async listUsers(limit = 500): Promise<Array<{ id: string; data: Record<string, any> }>> {
      const snap = await db.collection("users").limit(limit).get();
      return snap.docs.map((d) => ({ id: d.id, data: d.data() || {} }));
    },

    async writeAuditLog(
      action: string,
      targetUid: string,
      actorUid: string,
      details: Record<string, any>
    ): Promise<void> {
      const nowIso = new Date().toISOString();
      const auditId = `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      await db.collection("audit_logs").doc(auditId).set({
        action,
        targetUid,
        actorUid,
        details,
        createdAt: nowIso,
        timestamp: nowIso,
      });
    },
  };
}
