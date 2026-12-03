const mongoose = require('mongoose');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

// Disable Mongoose command buffering so queries fail-fast when offline
// instead of hanging for 10000ms
mongoose.set('bufferCommands', false);

const globalCache = globalThis.__sktMongooseCache || {
  conn: null,
  promise: null,
  lastError: null,
  autoSeedAttempted: false,
};
globalThis.__sktMongooseCache = globalCache;

async function autoSeedIfEmpty() {
  if (globalCache.autoSeedAttempted) return;
  globalCache.autoSeedAttempted = true;
  try {
    const Designer = require('../models/Designer');
    const designerCount = await Designer.countDocuments().catch(() => 0);
    if (designerCount === 0) {
      const { getJsonDb } = require('../utils/dbFallback');
      const db = getJsonDb();
      if (Array.isArray(db.designers) && db.designers.length > 0) {
        await Designer.insertMany(db.designers).catch((e) =>
          console.warn('[AutoSeed] Designer insert err:', e.message)
        );
        console.log(`[AutoSeed] Seeded ${db.designers.length} designers to MongoDB`);
      }
    }
  } catch (err) {
    console.warn('[AutoSeed] Note:', err.message);
  }
}

async function connectDB() {
  if (mongoose.connection && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    globalCache.lastError = 'MONGODB_URI environment variable is not set';
    console.warn('[MongoDB] MONGODB_URI not set. Running in resilient JSON dataset fallback mode.');
    return null;
  }

  if (!globalCache.promise) {
    globalCache.promise = mongoose
      .connect(uri, {
        serverSelectionTimeoutMS: 10000,
        connectTimeoutMS: 10000,
        maxPoolSize: 10,
      })
      .then((conn) => {
        globalCache.conn = conn;
        globalCache.lastError = null;
        console.log(`[MongoDB] Connected successfully to: ${conn.connection.host}/${conn.connection.name}`);
        autoSeedIfEmpty().catch(() => {});
        return conn;
      })
      .catch((err) => {
        globalCache.promise = null;
        globalCache.conn = null;
        globalCache.lastError = err.message;
        console.warn(`[MongoDB] Connection failed (${err.message}).`);
        return null;
      });
  }

  return globalCache.promise;
}

function getDbStatus() {
  const readyState = mongoose.connection ? mongoose.connection.readyState : 0;
  return {
    connected: readyState === 1,
    readyState,
    hasUri: Boolean(process.env.MONGODB_URI),
    dbName: mongoose.connection?.name || null,
    lastError: globalCache.lastError,
  };
}

connectDB.getDbStatus = getDbStatus;

module.exports = connectDB;
