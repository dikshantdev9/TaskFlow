const { getDb } = require('../config/db');

/** Recursively convert Firestore Timestamps into JS Date instances. */
function fromFirestoreValue(val) {
  if (val === null || val === undefined) return val;
  if (typeof val.toDate === 'function') return val.toDate();
  if (val instanceof Date) return val;
  if (Array.isArray(val)) return val.map(fromFirestoreValue);
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = fromFirestoreValue(v);
    }
    return out;
  }
  return val;
}

/** Recursively clone plain data for Firestore writes (stripping functions/undefined). */
function toPlainData(val) {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) return val;
  if (Array.isArray(val)) return val.map(toPlainData);
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (v === undefined || typeof v === 'function') continue;
      out[k] = toPlainData(v);
    }
    return out;
  }
  return val;
}

function toDateOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (typeof val.toDate === 'function') return val.toDate();
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getByPath(obj, dotPath) {
  return dotPath.split('.').reduce((acc, part) => (acc == null ? undefined : acc[part]), obj);
}

function setByPath(obj, dotPath, value) {
  const parts = dotPath.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') {
      cur[parts[i]] = {};
    }
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

function makeValidationError(field, message) {
  const err = new Error(message);
  err.name = 'ValidationError';
  err.errors = { [field]: { message } };
  return err;
}

function makeDuplicateError(field, value) {
  const err = new Error(`Duplicate value for ${field}`);
  err.code = 11000;
  err.keyValue = { [field]: value };
  return err;
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !(v instanceof RegExp);
}

function normalizeComparable(v) {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    const t = Date.parse(v);
    if (!Number.isNaN(t)) return t;
  }
  return v;
}

function matchesCondition(docVal, cond) {
  if (cond instanceof RegExp) {
    if (Array.isArray(docVal)) return docVal.some((item) => cond.test(String(item)));
    return cond.test(String(docVal ?? ''));
  }

  if (isPlainObject(cond)) {
    for (const [op, target] of Object.entries(cond)) {
      if (op === '$ne') {
        if (target === null) {
          if (docVal === null || docVal === undefined) return false;
        } else if (String(docVal) === String(target)) {
          return false;
        }
      } else if (op === '$in') {
        const set = new Set((target || []).map((x) => String(x)));
        if (Array.isArray(docVal)) {
          if (!docVal.some((x) => set.has(String(x)))) return false;
        } else if (!set.has(String(docVal))) {
          return false;
        }
      } else if (op === '$lt' || op === '$lte' || op === '$gt' || op === '$gte') {
        if (docVal === null || docVal === undefined) return false;
        const a = normalizeComparable(docVal);
        const b = normalizeComparable(target);
        if (op === '$lt' && !(a < b)) return false;
        if (op === '$lte' && !(a <= b)) return false;
        if (op === '$gt' && !(a > b)) return false;
        if (op === '$gte' && !(a >= b)) return false;
      }
    }
    return true;
  }

  if (Array.isArray(docVal)) {
    return docVal.some((item) => String(item) === String(cond));
  }
  if (cond === null) return docVal === null || docVal === undefined;
  if (typeof cond === 'boolean' || typeof cond === 'number') return docVal === cond;
  return String(docVal) === String(cond);
}

function matchesFilter(doc, filter = {}) {
  if (!filter || Object.keys(filter).length === 0) return true;

  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or') {
      if (!Array.isArray(cond) || !cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const docVal = getByPath(doc, key);
    if (!matchesCondition(docVal, cond)) return false;
  }
  return true;
}

function compareValues(a, b, dir) {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;

  const av = a instanceof Date ? a.getTime() : typeof a === 'boolean' ? Number(a) : a;
  const bv = b instanceof Date ? b.getTime() : typeof b === 'boolean' ? Number(b) : b;

  if (typeof av === 'number' && typeof bv === 'number') {
    return (av - bv) * dir;
  }
  return String(av).localeCompare(String(bv)) * dir;
}

function sortDocs(docs, sortSpec) {
  if (!sortSpec || typeof sortSpec !== 'object') return docs;
  const entries = Object.entries(sortSpec);
  if (!entries.length) return docs;

  return docs.slice().sort((a, b) => {
    for (const [field, dir] of entries) {
      const cmp = compareValues(getByPath(a, field), getByPath(b, field), dir >= 0 ? 1 : -1);
      if (cmp !== 0) return cmp;
    }
    return 0;
  });
}

function applySelect(obj, selectSpec, hiddenFields = []) {
  const hidden = new Set(hiddenFields);
  let includeOnly = null;
  const exclude = new Set();

  if (typeof selectSpec === 'string' && selectSpec.trim()) {
    const tokens = selectSpec.trim().split(/\s+/);
    const positives = [];
    for (const tok of tokens) {
      if (tok.startsWith('+')) {
        hidden.delete(tok.slice(1));
      } else if (tok.startsWith('-')) {
        exclude.add(tok.slice(1));
      } else {
        positives.push(tok);
      }
    }
    if (positives.length) {
      includeOnly = new Set(['_id', ...positives]);
    }
  }

  for (const h of hidden) exclude.add(h);

  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (includeOnly && !includeOnly.has(k)) continue;
    if (exclude.has(k)) continue;
    out[k] = v;
  }
  return out;
}

async function commitBatchedWrites(ops) {
  if (!ops.length) return;
  const db = getDb();
  for (let i = 0; i < ops.length; i += 450) {
    const batch = db.batch();
    for (const fn of ops.slice(i, i + 450)) {
      fn(batch);
    }
    await batch.commit();
  }
}

/**
 * Create a Firestore-backed model exposing a concise Mongoose-compatible API
 * so existing controllers work cleanly without composite-index surprises.
 */
function createFirestoreModel(config) {
  const {
    collection,
    timestamps = true,
    hiddenFields = [],
    dateFields = [],
    idFields = [],
    uniqueFields = [],
    uniqueCompound = null,
    defaults = () => ({}),
    validate = () => {},
    beforeSave = null,
    methods = {},
    populateRefs = {},
  } = config;

  const colRef = () => getDb().collection(collection);

  function hydrateDoc(id, rawData, selectSpec = null, lean = false) {
    const plain = fromFirestoreValue({ _id: id, ...rawData });
    const projected = applySelect(plain, selectSpec, hiddenFields);
    if (lean) return projected;

    const instance = { ...projected };

    Object.defineProperty(instance, 'toObject', {
      enumerable: false,
      value() {
        return toPlainData({ ...this });
      },
    });

    Object.defineProperty(instance, 'save', {
      enumerable: false,
      async value() {
        const snapshotData = toPlainData({ ...this });
        delete snapshotData._id;

        // Normalize dates & IDs before persisting
        for (const df of dateFields) {
          if (getByPath(snapshotData, df) !== undefined) {
            setByPath(snapshotData, df, toDateOrNull(getByPath(snapshotData, df)));
          }
        }
        for (const idf of idFields) {
          if (snapshotData[idf] !== undefined) {
            snapshotData[idf] = snapshotData[idf] ? String(snapshotData[idf]) : null;
          }
        }

        if (beforeSave) {
          await beforeSave(snapshotData, { isNew: false, original: plain });
        }
        validate(snapshotData, { isNew: false });

        if (timestamps) {
          snapshotData.updatedAt = new Date();
        }

        // Preserve hidden fields not loaded into this instance via update()
        await colRef().doc(String(this._id)).update(snapshotData);
        Object.assign(this, fromFirestoreValue(snapshotData));
        return this;
      },
    });

    for (const [mName, mFn] of Object.entries(methods)) {
      Object.defineProperty(instance, mName, {
        enumerable: false,
        value: mFn,
      });
    }

    return instance;
  }

  function normalizeNewDoc(input) {
    const base = defaults();
    const doc = { ...base, ...toPlainData(input) };
    delete doc._id;

    for (const df of dateFields) {
      const cur = getByPath(doc, df);
      if (cur !== undefined) setByPath(doc, df, toDateOrNull(cur));
    }
    for (const idf of idFields) {
      if (doc[idf] !== undefined) {
        doc[idf] = doc[idf] ? String(doc[idf]) : null;
      }
    }

    if (timestamps) {
      const now = new Date();
      doc.createdAt = doc.createdAt ? toDateOrNull(doc.createdAt) || now : now;
      doc.updatedAt = doc.updatedAt ? toDateOrNull(doc.updatedAt) || now : now;
    }

    return doc;
  }

  async function checkUniqueness(doc, ignoreId = null) {
    for (const field of uniqueFields) {
      const val = doc[field];
      if (val === undefined || val === null) continue;
      const snap = await colRef().where(field, '==', val).limit(2).get();
      const conflict = snap.docs.find((d) => d.id !== ignoreId);
      if (conflict) throw makeDuplicateError(field, val);
    }

    if (uniqueCompound && Array.isArray(uniqueCompound)) {
      const [first, second] = uniqueCompound;
      if (doc[first] !== undefined && doc[second] !== undefined) {
        const snap = await colRef().where(first, '==', doc[first]).get();
        const conflict = snap.docs.find(
          (d) => d.id !== ignoreId && String(d.data()[second]) === String(doc[second])
        );
        if (conflict) throw makeDuplicateError(second, doc[second]);
      }
    }
  }

  async function fetchRawByFilter(filter = {}) {
    if (filter && filter._id && typeof filter._id !== 'object') {
      const snap = await colRef().doc(String(filter._id)).get();
      if (!snap.exists) return [];
      const row = { id: snap.id, data: snap.data() };
      return matchesFilter({ _id: row.id, ...fromFirestoreValue(row.data) }, filter) ? [row] : [];
    }

    // Push at most one simple equality predicate to Firestore to avoid composite index errors
    const preferredOrder = ['user', 'task', 'email', 'key', 'deleted', 'status'];
    const keys = Object.keys(filter || {});
    const candidateKeys = [
      ...preferredOrder.filter((k) => keys.includes(k)),
      ...keys.filter((k) => !preferredOrder.includes(k) && k !== '$or' && !k.includes('.')),
    ];

    let queryRef = colRef();
    for (const k of candidateKeys) {
      const v = filter[k];
      if (!isPlainObject(v) && !(v instanceof RegExp) && v !== undefined && v !== null) {
        const queryVal = idFields.includes(k) ? String(v) : v;
        queryRef = queryRef.where(k, '==', queryVal);
        break;
      }
    }

    const snap = await queryRef.get();
    const out = [];
    for (const docSnap of snap.docs) {
      const plain = { _id: docSnap.id, ...fromFirestoreValue(docSnap.data()) };
      if (matchesFilter(plain, filter)) {
        out.push({ id: docSnap.id, data: docSnap.data() });
      }
    }
    return out;
  }

  async function applyPopulates(docs, populates) {
    if (!populates.length || !docs.length) return docs;

    for (const pop of populates) {
      const pathName = typeof pop === 'string' ? pop : pop.path;
      const selectFields = typeof pop === 'string' ? pop._select : pop.select;
      const targetModel = populateRefs[pathName];
      if (!targetModel) continue;

      const ids = Array.from(
        new Set(
          docs
            .map((d) => d[pathName])
            .filter((v) => v !== null && v !== undefined && typeof v !== 'object')
            .map((v) => String(v))
        )
      );

      if (!ids.length) continue;

      const refs = ids.map((id) => getDb().collection(targetModel.collection).doc(id));
      const snaps = await getDb().getAll(...refs);
      const map = new Map();
      for (const s of snaps) {
        if (s.exists) {
          const data = fromFirestoreValue({ _id: s.id, ...s.data() });
          map.set(s.id, applySelect(data, selectFields || null, []));
        }
      }

      for (const d of docs) {
        const rawId = d[pathName];
        if (rawId && typeof rawId !== 'object') {
          d[pathName] = map.get(String(rawId)) || null;
        }
      }
    }

    return docs;
  }

  function buildQuery(executor, initialSelect = null) {
    const state = {
      selectSpec: initialSelect,
      sortSpec: null,
      limitCount: null,
      lean: false,
      populates: [],
    };

    const queryObj = {
      select(spec) {
        state.selectSpec = spec;
        return queryObj;
      },
      sort(spec) {
        state.sortSpec = spec;
        return queryObj;
      },
      limit(n) {
        state.limitCount = n;
        return queryObj;
      },
      lean() {
        state.lean = true;
        return queryObj;
      },
      populate(spec, selectFields) {
        if (typeof spec === 'string') {
          state.populates.push({ path: spec, select: selectFields });
        } else if (spec && spec.path) {
          state.populates.push(spec);
        }
        return queryObj;
      },
      then(resolve, reject) {
        return executor(state).then(resolve, reject);
      },
      catch(reject) {
        return executor(state).catch(reject);
      },
    };

    return queryObj;
  }

  const Model = {
    collection,
    makeValidationError,

    async create(input) {
      const doc = normalizeNewDoc(input);
      if (beforeSave) await beforeSave(doc, { isNew: true });
      validate(doc, { isNew: true });
      await checkUniqueness(doc);

      const ref = colRef().doc();
      await ref.set(doc);
      return hydrateDoc(ref.id, doc);
    },

    async insertMany(inputs = []) {
      if (!inputs.length) return [];
      const prepared = [];
      for (const item of inputs) {
        const doc = normalizeNewDoc(item);
        if (beforeSave) await beforeSave(doc, { isNew: true });
        validate(doc, { isNew: true });
        prepared.push({ ref: colRef().doc(), doc });
      }
      await commitBatchedWrites(prepared.map(({ ref, doc }) => (batch) => batch.set(ref, doc)));
      return prepared.map(({ ref, doc }) => hydrateDoc(ref.id, doc));
    },

    find(filter = {}, projection = null) {
      return buildQuery(async (state) => {
        const rows = await fetchRawByFilter(filter);
        let docs = rows.map((r) => hydrateDoc(r.id, r.data, state.selectSpec, state.lean));
        if (state.sortSpec) docs = sortDocs(docs, state.sortSpec);
        if (typeof state.limitCount === 'number') docs = docs.slice(0, state.limitCount);
        await applyPopulates(docs, state.populates);
        return docs;
      }, projection);
    },

    findOne(filter = {}, projection = null) {
      return buildQuery(async (state) => {
        const rows = await fetchRawByFilter(filter);
        if (!rows.length) return null;
        let docs = rows.map((r) => hydrateDoc(r.id, r.data, state.selectSpec, state.lean));
        if (state.sortSpec) docs = sortDocs(docs, state.sortSpec);
        const first = docs[0];
        await applyPopulates([first], state.populates);
        return first;
      }, projection);
    },

    findById(id, projection = null) {
      return buildQuery(async (state) => {
        if (!id) return null;
        const snap = await colRef().doc(String(id)).get();
        if (!snap.exists) return null;
        const doc = hydrateDoc(snap.id, snap.data(), state.selectSpec, state.lean);
        await applyPopulates([doc], state.populates);
        return doc;
      }, projection);
    },

    findByIdAndUpdate(id, patch = {}, opts = {}) {
      return Model.findOneAndUpdate({ _id: id }, patch, opts);
    },

    findOneAndUpdate(filter = {}, patch = {}, opts = {}) {
      return buildQuery(async (state) => {
        const rows = await fetchRawByFilter(filter);
        if (!rows.length) return null;
        const target = rows[0];
        const existing = fromFirestoreValue({ _id: target.id, ...target.data });
        const cleanPatch = toPlainData(patch);

        for (const df of dateFields) {
          if (getByPath(cleanPatch, df) !== undefined) {
            setByPath(cleanPatch, df, toDateOrNull(getByPath(cleanPatch, df)));
          }
        }
        for (const idf of idFields) {
          if (cleanPatch[idf] !== undefined) {
            cleanPatch[idf] = cleanPatch[idf] ? String(cleanPatch[idf]) : null;
          }
        }

        const merged = { ...existing, ...cleanPatch };
        delete merged._id;

        if (beforeSave) await beforeSave(merged, { isNew: false, original: existing });
        if (opts.runValidators) validate(merged, { isNew: false });

        if (timestamps) {
          cleanPatch.updatedAt = new Date();
          merged.updatedAt = cleanPatch.updatedAt;
        }

        await colRef().doc(target.id).update(cleanPatch);
        const out = hydrateDoc(target.id, merged, state.selectSpec, state.lean);
        await applyPopulates([out], state.populates);
        return out;
      });
    },

    async findByIdAndDelete(id) {
      if (!id) return null;
      const ref = colRef().doc(String(id));
      const snap = await ref.get();
      if (!snap.exists) return null;
      await ref.delete();
      return hydrateDoc(snap.id, snap.data());
    },

    async findOneAndDelete(filter = {}) {
      const rows = await fetchRawByFilter(filter);
      if (!rows.length) return null;
      const target = rows[0];
      await colRef().doc(target.id).delete();
      return hydrateDoc(target.id, target.data);
    },

    async deleteMany(filter = {}) {
      const rows = await fetchRawByFilter(filter);
      await commitBatchedWrites(rows.map((r) => (batch) => batch.delete(colRef().doc(r.id))));
      return { deletedCount: rows.length };
    },

    async updateMany(filter = {}, patch = {}) {
      const rows = await fetchRawByFilter(filter);
      const cleanPatch = toPlainData(patch);
      for (const idf of idFields) {
        if (cleanPatch[idf] !== undefined) {
          cleanPatch[idf] = cleanPatch[idf] ? String(cleanPatch[idf]) : null;
        }
      }
      if (timestamps) cleanPatch.updatedAt = new Date();

      await commitBatchedWrites(rows.map((r) => (batch) => batch.update(colRef().doc(r.id), cleanPatch)));
      return { modifiedCount: rows.length };
    },

    async countDocuments(filter = {}) {
      const entries = Object.entries(filter || {});
      if (entries.length === 0) {
        const agg = await colRef().count().get();
        return agg.data().count;
      }
      if (entries.length === 1) {
        const [k, v] = entries[0];
        if (!isPlainObject(v) && !(v instanceof RegExp) && !k.includes('.') && k !== '$or') {
          const queryVal = idFields.includes(k) ? String(v) : v;
          const agg = await colRef().where(k, '==', queryVal).count().get();
          return agg.data().count;
        }
      }
      const rows = await fetchRawByFilter(filter);
      return rows.length;
    },
  };

  return Model;
}

module.exports = { createFirestoreModel, makeValidationError };
