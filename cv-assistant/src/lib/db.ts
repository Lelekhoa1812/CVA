import mongoose from 'mongoose';

function getMongoUri(): string {
  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error('Missing MONGO_URI in environment');
  return uri;
}

declare global {
  var mongoose: { conn: typeof import('mongoose') | null; promise: Promise<typeof import('mongoose')> | null } | undefined;
}

if (!global.mongoose) {
  global.mongoose = { conn: null, promise: null };
}

/** True when this process has a database to use: a MONGO_URI, a connection in progress, or an open one. Does not connect. */
export function hasDatabaseTarget(): boolean {
  return Boolean(process.env.MONGO_URI) || Boolean(global.mongoose?.promise) || mongoose.connection.readyState === 1;
}

export async function connectToDatabase(): Promise<typeof mongoose> {
  const state = global.mongoose!;
  if (state.conn) {
    return state.conn as unknown as typeof mongoose;
  }
  if (!state.promise) {
    state.promise = mongoose.connect(getMongoUri(), {
      dbName: 'cv_assistant',
      serverSelectionTimeoutMS: 10_000,
      // A stuck connection must fail while the request can still say so, and many small instances share the database's connection limit.
      socketTimeoutMS: 45_000,
      maxPoolSize: 10,
      maxIdleTimeMS: 60_000,
    });
  }
  try {
    state.conn = await state.promise;
  } catch (error) {
    // Forget the failed attempt. Keeping it would make every later request on this instance fail with the same old error.
    state.promise = null;
    throw error;
  }
  return state.conn as unknown as typeof mongoose;
}


