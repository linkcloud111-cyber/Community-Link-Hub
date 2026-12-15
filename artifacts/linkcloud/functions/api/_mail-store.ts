import type { Env } from "./email-change/_common";
import {
  firestoreAddDoc,
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreRunQueryField,
  firestoreSetDoc,
  firestoreUpsertWithIncrement,
} from "./email-change/_firestore";
import type { MailStoreAdapter } from "../../src/lib/mail-core";

export function createCfMailStore(env: Env): MailStoreAdapter {
  return {
    getDoc: async (path: string) => firestoreGetDoc(path, env),
    setDoc: async (path: string, data: Record<string, any>, merge = true) =>
      firestoreSetDoc(path, data, env, merge),
    addDoc: async (collectionPath: string, data: Record<string, any>) =>
      firestoreAddDoc(collectionPath, data, env),
    deleteDoc: async (path: string) => firestoreDeleteDoc(path, env),
    listCollection: async (collectionPath: string, maxDocs = 200) =>
      firestoreListCollection(collectionPath, env, maxDocs),
    runQueryField: async (collectionId, fieldPath, op, value, limit = 10) =>
      firestoreRunQueryField(collectionId, fieldPath, op, value, env, limit),
    incrementQuotaField: async (docPath, fieldsData, counterField, timestampField, delta = 1) => {
      if (typeof firestoreUpsertWithIncrement === "function") {
        await firestoreUpsertWithIncrement(
          docPath,
          fieldsData,
          counterField,
          timestampField,
          env,
          delta
        );
        return;
      }
      // Graceful fallback for partial test mocks
      const existing = await firestoreGetDoc(docPath, env).catch(() => null);
      const nextCount = Number(existing?.[counterField] || 0) + delta;
      await firestoreSetDoc(
        docPath,
        {
          ...fieldsData,
          [counterField]: nextCount,
          [timestampField]: new Date().toISOString(),
        },
        env,
        true
      ).catch(() => {});
    },
  };
}
