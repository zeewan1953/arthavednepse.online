import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getDatabase, type Database } from "firebase/database";
import { getStorage, type FirebaseStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  databaseURL: process.env.NEXT_PUBLIC_FIREBASE_DATABASE_URL ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? "",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};

export const isFirebaseConfigured = (): boolean =>
  typeof window !== "undefined" &&
  !!firebaseConfig.apiKey &&
  !!firebaseConfig.databaseURL &&
  !!firebaseConfig.projectId;

let _app: ReturnType<typeof initializeApp> | null = null;
let _auth: Auth | null = null;
let _db: Database | null = null;
let _storage: FirebaseStorage | null = null;

function ensure() {
  if (typeof window === "undefined") return;
  if (_app) return;
  if (!isFirebaseConfigured()) return;
  _app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  _auth = getAuth(_app);
  _db = getDatabase(_app);
  _storage = getStorage(_app);
}

export function getFirebaseAuth(): Auth | null {
  ensure();
  return _auth;
}
export function getFirebaseDb(): Database | null {
  ensure();
  return _db;
}
export function getFirebaseStorage(): FirebaseStorage | null {
  ensure();
  return _storage;
}

// Back-compat exports (may be null on server)
export const firebaseApp = null;
export const firebaseAuth = null as unknown as Auth;
export const firebaseDb = null as unknown as Database;
export const firebaseStorage = null as unknown as FirebaseStorage;