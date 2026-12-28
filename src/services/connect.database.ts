import mongoose from "mongoose";
import { MONGODB_URI } from "../config/environment";

export async function connectToDatabase(): Promise<void> {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log("Connected to MongoDB");
  } catch (error) {
    console.error("Error connecting to MongoDB:", error);
    throw error;
  }
}

export async function closeConnection(): Promise<void> {
  await mongoose.connection.close();
  console.log("Disconnected from MongoDB");
}
