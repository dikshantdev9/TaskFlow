const fs = require('fs');
const path = require('path');
const { initializeApp, getApps, getApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

let firestoreInstance = null;

/**
 * Load Firebase service account credentials from environment variables.
 * Supports:
 * 1. FIREBASE_SERVICE_ACCOUNT_BASE64 (base64-encoded JSON)
 * 2. FIREBASE_SERVICE_ACCOUNT_JSON (raw JSON string)
 * 3. FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY
 * 4. FIREBASE_SERVICE_ACCOUNT_PATH / GOOGLE_APPLICATION_CREDENTIALS (local JSON file)
 */
function loadServiceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
    const raw = Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64.trim(), 'base64').toString('utf8');
    return JSON.parse(raw);
  }

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  }

  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return {
      projectId: process.env.FIREBASE_PROJECT_ID.trim(),
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL.trim(),
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    };
  }

  const credPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credPath) {
    const resolved = path.isAbsolute(credPath) ? credPath : path.resolve(process.cwd(), credPath);
    if (fs.existsSync(resolved)) {
      return JSON.parse(fs.readFileSync(resolved, 'utf8'));
    }
  }

  return null;
}

/**
 * Initialize Firebase Admin SDK and return the Cloud Firestore instance.
 * Safe to call repeatedly across serverless invocations.
 */
async function connectDB() {
  if (firestoreInstance) return firestoreInstance;

  let app;
  if (!getApps().length) {
    const serviceAccount = loadServiceAccount();
    if (!serviceAccount) {
      throw new Error(
        'Firebase credentials are missing. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY (or FIREBASE_SERVICE_ACCOUNT_BASE64).'
      );
    }

    app = initializeApp({
      credential: cert(serviceAccount),
    });
  } else {
    app = getApp();
  }

  const db = getFirestore(app);
  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch (err) {
    if (!/already been initialized/i.test(err.message)) {
      throw err;
    }
  }

  firestoreInstance = db;
  console.log(`[db] Cloud Firestore connected (project: ${process.env.FIREBASE_PROJECT_ID || app.options.projectId || 'default'})`);
  return firestoreInstance;
}

function getDb() {
  if (firestoreInstance) return firestoreInstance;
  if (getApps().length) {
    firestoreInstance = getFirestore(getApp());
    return firestoreInstance;
  }
  throw new Error('Firestore not initialized. Ensure connectDB() runs before database queries.');
}

module.exports = connectDB;
module.exports.getDb = getDb;
