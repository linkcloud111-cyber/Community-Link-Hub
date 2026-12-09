import { type Env } from "../email-change/_common";
import {
  buildFirestoreDocResourceName,
  firestoreCommitWrites,
  firestoreGetDoc,
  firestoreGetDocWithMeta,
  toFirestoreFields,
} from "../email-change/_firestore";

export async function allocateNextSequentialUidRest(env: Env): Promise<string> {
  const maxAttempts = 6;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const seqMeta = await firestoreGetDocWithMeta("counters/userSequence", env);
    const seqData = seqMeta.data;
    const currentNumber = typeof seqData?.currentNumber === "number" ? seqData.currentNumber : 100;
    const prefix = String(seqData?.prefix || "linkcloud");

    let nextNumber = currentNumber + 1;
    let candidateUid = `${prefix}${nextNumber}`;

    let existingRegistry = await firestoreGetDoc(`accountUidRegistry/${encodeURIComponent(candidateUid)}`, env);
    while (existingRegistry) {
      nextNumber++;
      candidateUid = `${prefix}${nextNumber}`;
      existingRegistry = await firestoreGetDoc(`accountUidRegistry/${encodeURIComponent(candidateUid)}`, env);
    }

    const nowIso = new Date().toISOString();
    const counterData = {
      currentNumber: nextNumber,
      prefix,
      updatedAt: nowIso,
      updatedBy: "system_provisioner",
    };
    const registryData = {
      accountUid: candidateUid,
      firebaseUid: candidateUid,
      status: "active",
      activatedAt: nowIso,
    };

    try {
      await firestoreCommitWrites(
        [
          {
            update: {
              name: buildFirestoreDocResourceName("counters/userSequence", env),
              fields: toFirestoreFields(counterData),
            },
            updateMask: { fieldPaths: Object.keys(counterData) },
            currentDocument: seqMeta.updateTime ? { updateTime: seqMeta.updateTime } : { exists: false },
          },
          {
            update: {
              name: buildFirestoreDocResourceName(`accountUidRegistry/${encodeURIComponent(candidateUid)}`, env),
              fields: toFirestoreFields(registryData),
            },
            currentDocument: { exists: false },
          },
        ],
        env
      );
      return candidateUid;
    } catch (err: any) {
      const status = Number(err?.status || 0);
      const msg = String(err?.message || "");
      const isConflict =
        status === 400 ||
        status === 409 ||
        msg.includes("FAILED_PRECONDITION") ||
        msg.includes("ALREADY_EXISTS") ||
        msg.includes("ABORTED");
      if (!isConflict || attempt === maxAttempts - 1) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 25 * (attempt + 1)));
    }
  }
  throw new Error("Failed to allocate unique canonical sequential UID after contention retries.");
}
