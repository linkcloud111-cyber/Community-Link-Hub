import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { MailStoreAdapter } from "../lib/mail-core";

export function createNodeMailStore(firestore: Firestore): MailStoreAdapter {
  return {
    getDoc: async (path: string) => {
      const snap = await firestore.doc(path).get();
      if (!snap.exists) return null;
      return { id: snap.id, ...(snap.data() || {}) };
    },
    setDoc: async (path: string, data: Record<string, any>, merge = true) => {
      await firestore.doc(path).set(data, { merge });
    },
    createDocIfAbsent: async (
      path: string,
      data: Record<string, any>
    ): Promise<"created" | "exists"> => {
      try {
        await firestore.doc(path).create(data);
        return "created";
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
    addDoc: async (collectionPath: string, data: Record<string, any>) => {
      const ref = await firestore.collection(collectionPath).add(data);
      return ref.id;
    },
    deleteDoc: async (path: string) => {
      await firestore.doc(path).delete();
    },
    listCollection: async (collectionPath: string, maxDocs = 200) => {
      const snap = await firestore.collection(collectionPath).limit(maxDocs).get();
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
    },
    runQueryField: async (collectionId, fieldPath, op, value, limit = 10) => {
      const firestoreOp = op === "IN" ? "in" : "==";
      const snap = await firestore
        .collection(collectionId)
        .where(fieldPath, firestoreOp, value)
        .limit(limit)
        .get();
      return snap.docs.map((d) => ({ id: d.id, ...(d.data() || {}) }));
    },
    incrementQuotaField: async (docPath, fieldsData, counterField, timestampField, delta = 1) => {
      await firestore.doc(docPath).set(
        {
          ...fieldsData,
          [counterField]: FieldValue.increment(delta),
          [timestampField]: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
    },
  };
}
