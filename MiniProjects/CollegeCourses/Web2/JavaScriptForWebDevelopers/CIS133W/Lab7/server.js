import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { MongoClient, ObjectId } from "mongodb";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const MONGO_URL = "mongodb://127.0.0.1:27017";
const DB_NAME = "onionLab";
const COLLECTION_NAME = "items";

const app = express();
app.use(express.static(path.join(__dirname, "public")));

let itemsCollection;

app.get("/api/items", async (req, res) => {
  try {
    const items = await itemsCollection.find({}).toArray();
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch items." });
  }
});

app.get("/api/items/:id", async (req, res) => {
  try {
    if (!ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ error: "Invalid item ID." });
    }
    const item = await itemsCollection.findOne({ _id: new ObjectId(req.params.id) });
    if (!item) {
      return res.status(404).json({ error: "Item not found." });
    }
    res.json(item);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch item." });
  }
});

async function startServer() {
  const client = new MongoClient(MONGO_URL);
  await client.connect();
  itemsCollection = client.db(DB_NAME).collection(COLLECTION_NAME);

  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
