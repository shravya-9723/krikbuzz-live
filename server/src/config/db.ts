import mongoose from 'mongoose';

export async function connectDatabase(mongodbUri: string): Promise<void> {
  mongoose.set('strictQuery', true);

  mongoose.connection.on('error', (error) => {
    console.error('MongoDB connection error:', error.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('MongoDB disconnected.');
  });

  await mongoose.connect(mongodbUri, {
    serverSelectionTimeoutMS: 10000,
  });

  console.log('Connected to MongoDB Atlas successfully.');
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
