/** RestoreGate: deterministic, fail-closed sample policy evaluation.
 * Inputs are synthetic observations, not a claim about a real backup.
 */
const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/;
function timestamp(x) {
  return typeof x === 'string' && iso.test(x) && Number.isFinite(Date.parse(x)) &&
    new Date(x).toISOString().replace('.000Z','Z') === x ? Date.parse(x) : NaN;
}
const unique = a => [...new Set(a)].sort();
const allowed = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) &&
  Object.keys(o).every(k=>keys.includes(k)) && keys.every(k=>Object.hasOwn(o,k));
export function evaluate(policy, evidence) {
  const holds = [], blocks = [];
  if (!allowed(policy,['schema','requiredRoles','maxAgeHours']) ||
      policy.schema !== 'restoregate-policy-v1' ||
      !Array.isArray(policy.requiredRoles) || policy.requiredRoles.length === 0 ||
      policy.requiredRoles.some(x=>typeof x !== 'string' || !/^[a-z][a-z-]*$/.test(x)) ||
      unique(policy.requiredRoles).length !== policy.requiredRoles.length ||
      !Number.isSafeInteger(policy.maxAgeHours) || policy.maxAgeHours < 1 ||
      policy.maxAgeHours > 720) {
    return { status:'HOLD', reasons:['INVALID_POLICY'] };
  }
  if (!allowed(evidence,['schema','caseId','snapshotId','snapshotAt','assessedAt','observations']) ||
      evidence.schema !== 'restoregate-evidence-v1' ||
      !/^rgcase\d{3}$/.test(evidence.caseId) ||
      typeof evidence.snapshotId !== 'string' || !/^[a-z0-9-]+$/.test(evidence.snapshotId) ||
      !Array.isArray(evidence.observations)) {
    return { status:'HOLD', reasons:['INVALID_EVIDENCE'] };
  }
  const snapshot = timestamp(evidence.snapshotAt), now = timestamp(evidence.assessedAt);
  if (!Number.isFinite(snapshot) || !Number.isFinite(now) || now < snapshot)
    return { status:'HOLD', reasons:['INVALID_ASSESSMENT_TIME'] };
  const byRole = new Map();
  for (const ob of evidence.observations) {
    if (!allowed(ob,['role','snapshotId','checkedAt','isolated','result']) ||
        !policy.requiredRoles.includes(ob.role) ||
        typeof ob.isolated !== 'boolean' ||
        !['match','mismatch','unavailable'].includes(ob.result) ||
        !Number.isFinite(timestamp(ob.checkedAt))) {
      holds.push('INVALID_OBSERVATION'); continue;
    }
    if (ob.snapshotId !== evidence.snapshotId) { holds.push('WRONG_SNAPSHOT:'+ob.role); continue; }
    if (!byRole.has(ob.role)) byRole.set(ob.role,[]);
    byRole.get(ob.role).push(ob);
  }
  for (const role of policy.requiredRoles) {
    const all = byRole.get(role) ?? [];
    const rows = all.filter(o => timestamp(o.checkedAt)>=snapshot &&
      timestamp(o.checkedAt)<=now &&
      now-timestamp(o.checkedAt)<=policy.maxAgeHours*3600000 && o.isolated);
    if (!rows.length) { holds.push('NO_CURRENT_ISOLATED_RESTORE:'+role); continue; }
    if (new Set(rows.map(o=>o.result)).size > 1) blocks.push('CONFLICTING_RESULTS:'+role);
    if (rows.some(o=>o.result==='mismatch')) blocks.push('CONTENT_MISMATCH:'+role);
    if (rows.some(o=>o.result==='unavailable')) holds.push('UNAVAILABLE:'+role);
  }
  return { status:blocks.length?'BLOCK':holds.length?'HOLD':'READY', reasons:unique([...blocks,...holds]) };
}
export function extractRecord(content, marker) {
  if (typeof content !== 'string') throw new Error('missing retrieved content');
  const lines=content.split(/\r?\n/).filter(line=>line.startsWith(marker+' '));
  if (lines.length!==1) throw new Error('expected unique record '+marker);
  return JSON.parse(lines[0].slice(marker.length+1));
}
