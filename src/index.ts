import express from "express";
import path from "path";
import apiRoutes from "./routes/v1/api";
import chatRoutes from "./routes/v1/chat";
import { connectToDatabase } from "./services/connect.database";

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

app.use("/api", apiRoutes);
app.use("/api/sessions", chatRoutes);
app.use(express.static(path.resolve(__dirname, "../public")));

async function startServer() {
  try {
    await connectToDatabase();
    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Failed to start the server:", error);
    process.exit(1);
  }
}

startServer();
