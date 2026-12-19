import { getServiceAccount, type Env } from "./_common";
import { getGoogleAccessToken } from "./_firebase-admin";

function getProjectId(env: Env): string {
  const sa = getServiceAccount(env);
  return (
    sa?.project_id ||
    env.FIREBASE_PROJECT_ID ||
    env.VITE_FIREBASE_PROJECT_ID ||
    "linkcloud-5bb2f"
  );
}

// Convert Firestore REST field value to native JS value
function fromFirestoreValue(valObj: any): any {
  if (!valObj || typeof valObj !== "object") return undefined;
  if ("stringValue" in valObj) return valObj.stringValue;
  if ("integerValue" in valObj) return parseInt(valObj.integerValue, 10);
  if ("doubleValue" in valObj) return parseFloat(valObj.doubleValue);
  if ("booleanValue" in valObj) return valObj.booleanValue;
  if ("timestampValue" in valObj) return valObj.timestampValue;
  if ("nullValue" in valObj) return null;
  if ("mapValue" in valObj) return fromFirestoreFields(valObj.mapValue.fields);
  if ("arrayValue" in valObj) {
    const vals = Array.isArray(valObj.arrayValue?.values) ? valObj.arrayValue.values : [];
    return vals.map((item: any) => fromFirestoreValue(item));
  }
  return undefined;
}

// Convert Firestore REST field object to native JS value
export function fromFirestoreFields(fields: any): any {
  if (!fields) return {};
  const result: any = {};
  for (const [key, valObj] of Object.entries(fields as Record<string, any>)) {
    const converted = fromFirestoreValue(valObj);
    if (converted !== undefined) {
      result[key] = converted;
    }
  }
  return result;
}

function toFirestoreValue(val: any): any {
  if (val === undefined) return undefined;
  if (val === null) return { nullValue: null };
  if (typeof val === "string") return { stringValue: val };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: val.toString() } : { doubleValue: val };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreValue(item)).filter((v) => v !== undefined),
      },
    };
  }
  if (typeof val === "object") {
    return { mapValue: { fields: toFirestoreFields(val) } };
  }
  return undefined;
}

// Convert native JS object to Firestore REST fields object
export function toFirestoreFields(obj: Record<string, any>): any {
  const fields: any = {};
  for (const [key, val] of Object.entries(obj)) {
    const converted = toFirestoreValue(val);
    if (converted !== undefined) {
      fields[key] = converted;
    }
  }
  return fields;
}

function makeFirestoreHttpError(label: string, status: number, text: string): Error & { status?: number } {
  const err: Error & { status?: number } = new Error(`${label} failed: ${status} ${text}`);
  err.status = status;
  return err;
}

const FIRESTORE_FETCH_TIMEOUT_MS = 5000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = FIRESTORE_FETCH_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === "AbortError") {
      const timeoutErr: Error & { status?: number } = new Error(
        `Firestore REST request timed out after ${timeoutMs}ms`
      );
      timeoutErr.status = 504;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function firestoreGetDoc(
  path: string,
  env: Env
): Promise<{ id: string; [key: string]: any } | null> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {};

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}`;
  const res = await fetchWithTimeout(url, { headers });
  if (res.status === 404) return null;
  if (!res.ok) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore GET ${path}`, res.status, text);
  }

  const docData: any = await res.json();
  const id = docData.name ? docData.name.split("/").pop() : path.split("/").pop();
  return { id, ...fromFirestoreFields(docData.fields) };
}

export async function firestoreSetDoc(
  path: string,
  data: Record<string, any>,
  env: Env,
  merge = true
): Promise<void> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  let url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}`;
  if (merge) {
    const updateMasks = Object.keys(data).map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`);
    url += `?${updateMasks.join("&")}`;
  }

  const res = await fetchWithTimeout(url, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ fields: toFirestoreFields(data) }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore PATCH ${path}`, res.status, text);
  }
}

/**
 * Atomically updates `setData` fields AND removes `deleteFields` from a Firestore document
 * via Firestore REST v1 `updateMask.fieldPaths` (any field listed in updateMask but omitted
 * from `fields` is deleted by Firestore).
 */
export async function firestorePatchAndDeleteFields(
  path: string,
  setData: Record<string, any>,
  deleteFields: string[],
  env: Env
): Promise<void> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const deleteSet = new Set(deleteFields.filter((f) => typeof f === "string" && f.length > 0));
  const cleanSet: Record<string, any> = {};
  for (const [k, v] of Object.entries(setData || {})) {
    if (!deleteSet.has(k) && v !== undefined) {
      cleanSet[k] = v;
    }
  }

  const maskKeys = Array.from(new Set([...Object.keys(cleanSet), ...Array.from(deleteSet)]));
  if (maskKeys.length === 0) return;

  const qs = maskKeys.map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`).join("&");
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}?${qs}`;

  const res = await fetchWithTimeout(url, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ fields: toFirestoreFields(cleanSet) }),
  });

  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore PATCH-DELETE ${path}`, res.status, text);
  }
}

export async function firestoreAddDoc(
  collectionPath: string,
  data: Record<string, any>,
  env: Env
): Promise<string> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionPath}`;
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ fields: toFirestoreFields(data) }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore POST ${collectionPath}`, res.status, text);
  }

  const docData: any = await res.json();
  return docData.name ? String(docData.name).split("/").pop() || "" : "";
}

/**
 * Atomic create-if-absent write using Firestore REST `currentDocument.exists=false`.
 * Returns `true` if created, `false` if a document already existed (409 ALREADY_EXISTS).
 */
export async function firestoreCreateDocIfAbsent(
  path: string,
  data: Record<string, any>,
  env: Env
): Promise<boolean> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}?currentDocument.exists=false`;
  const res = await fetchWithTimeout(url, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ fields: toFirestoreFields(data) }),
  });

  if (res.status === 409) {
    return false;
  }
  if (!res.ok) {
    const text = await res.text();
    if (text.includes("ALREADY_EXISTS")) return false;
    throw makeFirestoreHttpError(`Firestore CREATE ${path}`, res.status, text);
  }
  return true;
}

export async function firestoreDeleteDoc(path: string, env: Env): Promise<void> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {};

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}`;
  const res = await fetchWithTimeout(url, { method: "DELETE", headers });
  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore DELETE ${path}`, res.status, text);
  }
}

export async function firestoreListCollection(
  collectionPath: string,
  env: Env,
  maxDocs = 500
): Promise<Array<{ id: string; [key: string]: any }>> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {};

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const collected: Array<{ id: string; [key: string]: any }> = [];
  let pageToken = "";

  while (collected.length < maxDocs) {
    const batchSize = Math.min(300, maxDocs - collected.length);
    const qs = new URLSearchParams({ pageSize: String(batchSize) });
    if (pageToken) qs.set("pageToken", pageToken);

    const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${collectionPath}?${qs.toString()}`;
    const res = await fetchWithTimeout(url, { headers });
    if (res.status === 404) return collected;
    if (!res.ok) {
      const text = await res.text();
      throw makeFirestoreHttpError(`Firestore LIST ${collectionPath}`, res.status, text);
    }

    const data: any = await res.json();
    if (Array.isArray(data.documents) && data.documents.length > 0) {
      for (const docData of data.documents) {
        const id = docData.name ? String(docData.name).split("/").pop() || "" : "";
        collected.push({ id, ...fromFirestoreFields(docData.fields) });
      }
    }

    if (!data.nextPageToken || !Array.isArray(data.documents) || data.documents.length === 0) {
      break;
    }
    pageToken = data.nextPageToken;
  }

  return collected;
}

export async function firestoreRunQueryField(
  collectionId: string,
  fieldPath: string,
  op: "EQUAL" | "IN",
  value: string | boolean | string[],
  env: Env,
  limit = 10
): Promise<Array<{ id: string; [key: string]: any }>> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const filterValue =
    op === "IN"
      ? {
          arrayValue: {
            values: (Array.isArray(value) ? value : [value]).slice(0, 10).map((v) => ({
              stringValue: String(v),
            })),
          },
        }
      : typeof value === "boolean"
      ? { booleanValue: value }
      : { stringValue: String(value) };

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId }],
        where: {
          fieldFilter: {
            field: { fieldPath },
            op,
            value: filterValue,
          },
        },
        limit,
      },
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore runQuery ${collectionId}`, res.status, text);
  }

  const rows: any = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row: any) => row && row.document)
    .map((row: any) => {
      const docData = row.document;
      const id = docData.name ? String(docData.name).split("/").pop() || "" : "";
      return { id, ...fromFirestoreFields(docData.fields) };
    });
}

export async function firestoreRunQueryFieldPaginated(
  collectionId: string,
  fieldPath: string,
  value: string | boolean,
  env: Env,
  batchSize = 1000,
  maxDocs = 45000
): Promise<Array<{ id: string; [key: string]: any }>> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const filterValue = typeof value === "boolean" ? { booleanValue: value } : { stringValue: String(value) };
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;

  const collected: Array<{ id: string; [key: string]: any }> = [];
  let cursorDocName: string | null = null;

  while (collected.length < maxDocs) {
    const pageLimit = Math.min(batchSize, maxDocs - collected.length);
    const structuredQuery: Record<string, any> = {
      from: [{ collectionId }],
      where: {
        fieldFilter: {
          field: { fieldPath },
          op: "EQUAL",
          value: filterValue,
        },
      },
      orderBy: [{ field: { fieldPath: "__name__" }, direction: "ASCENDING" }],
      limit: pageLimit,
    };

    if (cursorDocName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: cursorDocName }],
        before: false,
      };
    }

    const res = await fetchWithTimeout(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ structuredQuery }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw makeFirestoreHttpError(`Firestore paginated runQuery ${collectionId}`, res.status, text);
    }

    const rows: any = await res.json();
    if (!Array.isArray(rows)) break;
    const docs = rows.filter((row: any) => row && row.document);
    if (docs.length === 0) break;

    for (const row of docs) {
      const docData = row.document;
      const id = docData.name ? String(docData.name).split("/").pop() || "" : "";
      collected.push({ id, ...fromFirestoreFields(docData.fields) });
      cursorDocName = docData.name || null;
    }

    if (docs.length < pageLimit || !cursorDocName) {
      break;
    }
  }

  return collected;
}

export async function firestoreIncrementField(
  docPath: string,
  fieldPath: string,
  delta: number,
  env: Env
): Promise<void> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`;
  const fullDocName = `projects/${projectId}/databases/(default)/documents/${docPath}`;
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers,
    body: JSON.stringify({
      writes: [
        {
          transform: {
            document: fullDocName,
            fieldTransforms: [
              {
                fieldPath,
                increment: { integerValue: String(delta) },
              },
            ],
          },
        },
      ],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore increment ${docPath}.${fieldPath}`, res.status, text);
  }
}

export async function firestoreGetDocWithMeta(
  path: string,
  env: Env
): Promise<{ data: { id: string; [key: string]: any } | null; updateTime: string | null }> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {};

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${path}`;
  const res = await fetchWithTimeout(url, { headers });
  if (res.status === 404) return { data: null, updateTime: null };
  if (!res.ok) {
    const text = await res.text();
    throw makeFirestoreHttpError(`Firestore GET ${path}`, res.status, text);
  }

  const docData: any = await res.json();
  const id = docData.name ? docData.name.split("/").pop() : path.split("/").pop();
  return {
    data: { id, ...fromFirestoreFields(docData.fields) },
    updateTime: typeof docData.updateTime === "string" ? docData.updateTime : null,
  };
}

export async function firestoreCommitWrites(
  writes: Array<Record<string, any>>,
  env: Env
): Promise<void> {
  const projectId = getProjectId(env);
  const serviceAccount = getServiceAccount(env);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (serviceAccount) {
    const token = await getGoogleAccessToken(serviceAccount);
    headers["Authorization"] = `Bearer ${token}`;
  }

  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`;
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ writes }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw makeFirestoreHttpError("Firestore commit", res.status, text);
  }
}

export function buildFirestoreDocResourceName(docPath: string, env: Env): string {
  const projectId = getProjectId(env);
  return `projects/${projectId}/databases/(default)/documents/${docPath}`;
}

export async function firestoreUpsertWithIncrement(
  docPath: string,
  fieldsData: Record<string, any>,
  counterField: string,
  timestampField: string,
  env: Env,
  delta = 1
): Promise<void> {
  const fullDocName = buildFirestoreDocResourceName(docPath, env);
  const fieldPaths = Object.keys(fieldsData);
  const write: Record<string, any> = {
    updateTransforms: [
      {
        fieldPath: counterField,
        increment: { integerValue: String(delta) },
      },
      {
        fieldPath: timestampField,
        setToServerValue: "REQUEST_TIME",
      },
    ],
  };

  if (fieldPaths.length > 0) {
    write.update = {
      name: fullDocName,
      fields: toFirestoreFields(fieldsData),
    };
    write.updateMask = { fieldPaths };
  } else {
    write.transform = {
      document: fullDocName,
      fieldTransforms: write.updateTransforms,
    };
    delete write.updateTransforms;
  }

  await firestoreCommitWrites([write], env);
}

