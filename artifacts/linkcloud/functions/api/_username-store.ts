import type { UsernameRegistryEntry, UsernameStoreAdapter } from "../../src/server/username-core";
import type { Env } from "./email-change/_common";
import {
  buildFirestoreDocResourceName,
  firestoreCommitWrites,
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreSetDoc,
  toFirestoreFields,
} from "./email-change/_firestore";

export function createCfUsernameStore(env: Env): UsernameStoreAdapter {
  return {
    async tryReserve(username: string, entry: UsernameRegistryEntry): Promise<"reserved" | "exists"> {
      const path = `usernameRegistry/${encodeURIComponent(username)}`;
      try {
        await firestoreCommitWrites(
          [
            {
              update: {
                name: buildFirestoreDocResourceName(path, env),
                fields: toFirestoreFields(entry),
              },
              currentDocument: { exists: false },
            },
          ],
          env
        );
        return "reserved";
      } catch (err: any) {
        const status = Number(err?.status || 0);
        const msg = String(err?.message || "");
        if (
          status === 400 ||
          status === 409 ||
          msg.includes("FAILED_PRECONDITION") ||
          msg.includes("ALREADY_EXISTS") ||
          msg.includes("ABORTED")
        ) {
          return "exists";
        }
        throw err;
      }
    },

    async getRegistry(username: string): Promise<UsernameRegistryEntry | null> {
      const doc = await firestoreGetDoc(`usernameRegistry/${encodeURIComponent(username)}`, env);
      return doc as UsernameRegistryEntry | null;
    },

    async updateRegistry(username: string, patch: Partial<UsernameRegistryEntry>): Promise<void> {
      await firestoreSetDoc(`usernameRegistry/${encodeURIComponent(username)}`, patch, env, true);
    },

    async deleteRegistry(username: string): Promise<void> {
      await firestoreDeleteDoc(`usernameRegistry/${encodeURIComponent(username)}`, env);
    },

    async getUser(uid: string): Promise<Record<string, any> | null> {
      return firestoreGetDoc(`users/${encodeURIComponent(uid)}`, env);
    },

    async updateUser(uid: string, patch: Record<string, any>): Promise<void> {
      await firestoreSetDoc(`users/${encodeURIComponent(uid)}`, patch, env, true);
    },

    async listUsers(limit = 500): Promise<Array<{ id: string; data: Record<string, any> }>> {
      const docs = await firestoreListCollection("users", env, limit);
      return docs.map((d) => ({ id: String(d.id || d.uid || ""), data: d }));
    },

    async writeAuditLog(
      action: string,
      targetUid: string,
      actorUid: string,
      details: Record<string, any>
    ): Promise<void> {
      const nowIso = new Date().toISOString();
      const auditId = `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      await firestoreSetDoc(
        `audit_logs/${encodeURIComponent(auditId)}`,
        {
          action,
          targetUid,
          actorUid,
          details,
          createdAt: nowIso,
          timestamp: nowIso,
        },
        env,
        false
      );
    },
  };
}
