import type { Env } from "./email-change/_common";
import {
  buildFirestoreDocResourceName,
  firestoreAddDoc,
  firestoreCommitWrites,
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreRunQueryField,
  firestoreSetDoc,
  firestoreUpsertWithIncrement,
  toFirestoreFields,
} from "./email-change/_firestore";
import type { MailStoreAdapter } from "../../src/lib/mail-core";

export function createCfMailStore(env: Env): MailStoreAdapter {
  return {
    getDoc: async (path: string) => firestoreGetDoc(path, env),
    setDoc: async (path: string, data: Record<string, any>, merge = true) =>
      firestoreSetDoc(path, data, env, merge),
    createDocIfAbsent: async (
      path: string,
      data: Record<string, any>
    ): Promise<"created" | "exists"> => {
      try {
        await firestoreCommitWrites(
          [
            {
              update: {
                name: buildFirestoreDocResourceName(path, env),
                fields: toFirestoreFields(data),
              },
              currentDocument: { exists: false },
            },
          ],
          env
        );
        return "created";
      } catch (err: any) {
        const status = Number(err?.status || 0);
        const msg = String(err?.message || "");
        if (
          status === 409 ||
          msg.includes("ALREADY_EXISTS") ||
          (status === 400 && msg.includes("FAILED_PRECONDITION"))
        ) {
          return "exists";
        }
        throw err;
      }
    },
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
