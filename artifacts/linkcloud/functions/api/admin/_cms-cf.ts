import { corsPreflightResponse, jsonResponse, type Env } from "../email-change/_common";
import {
  firestoreCreateDocIfAbsent,
  firestoreDeleteDoc,
  firestoreGetDoc,
  firestoreListCollection,
  firestoreSetDoc,
} from "../email-change/_firestore";
import type { CmsAuditEntry, CmsStorageAdapter } from "../../../src/server/cms-core";

export function createCloudflareCmsStorage(env: Env): CmsStorageAdapter {
  return {
    async getDoc(path: string) {
      return firestoreGetDoc(path, env);
    },
    async setDoc(path: string, data: Record<string, any>, merge = true) {
      await firestoreSetDoc(path, data, env, merge);
    },
    async createDocIfAbsent(path: string, data: Record<string, any>) {
      return firestoreCreateDocIfAbsent(path, data, env);
    },
    async deleteDoc(path: string) {
      await firestoreDeleteDoc(path, env);
    },
    async listCollection(collectionPath: string, limit = 200) {
      return firestoreListCollection(collectionPath, env, limit);
    },
    async addAuditLog(entry: CmsAuditEntry) {
      const { auditId, ...docBody } = entry;
      if (auditId && /^[A-Za-z0-9_-]{1,160}$/.test(auditId)) {
        await firestoreCreateDocIfAbsent(`audit_logs/${auditId}`, docBody, env);
        return;
      }
      const fallbackId = `audit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      await firestoreSetDoc(`audit_logs/${fallbackId}`, docBody, env, false);
    },
  };
}

export function cfCmsOptions(
  methods = "GET, POST, PUT, DELETE, OPTIONS",
  request?: Request,
  env?: Env
): Response {
  return corsPreflightResponse(request, env, methods);
}

export function cfResultResponse(
  res: { status: number; body: any },
  request?: Request,
  env?: Env
): Response {
  return jsonResponse(res.body, res.status, {}, request, env);
}
