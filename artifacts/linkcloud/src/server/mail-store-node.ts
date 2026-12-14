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
