import { MongoClient } from "mongodb";

const MONGO_URL = "mongodb://127.0.0.1:27017";
const DB_NAME = "onionLab";
const COLLECTION_NAME = "items";

const items = [
  {
    name: "Swamp Juice Master Brewer (Lab 1)",
    thumbnailUrl: "assets/images/calculator.webp",
    description: "A cauldron brewing calculator for balancing swamp water, slugs, and mud potion ratios.",
    details: "Shrek's premier Lab 1 application! Calibrate pounds of mud, onion extracts, snail slime, and secret swamp botanicals to calculate exact stench potency and juice volume.",
    appUrl: "items/calculator/Lab1/index.html",
    createdDate: "2024-09-15",
    modifiedDate: "2024-10-20"
  },
  {
    name: "Ogre Vidalia Prime Bulb",
    thumbnailUrl: "assets/images/vidalia.webp",
    description: "A classic sweet amber allium engineered for perimeter deterrence and multilayered structural depth.",
    details: "Grown exclusively along the nutrient-dense banks of the bog. This onion features an ultra-thick outer parchment shielding seven juicy, sweet, tear-gas-grade internal layers.",
    createdDate: "2025-06-10",
    modifiedDate: "2026-11-09"
  },
  {
    name: "Pungent Red Creek Onion",
    thumbnailUrl: "assets/images/red-onion.webp",
    description: "A potent crimson onion with a 99.8% tear index to keep unwanted swamp trespassers away.",
    details: "A striking magenta cultivar harvested during full moons near the Sulphur Stream. Boasts 4 high-tensile stalks and intense eye-watering properties guaranteed to deflect knights in armor.",
    createdDate: "2025-08-01",
    modifiedDate: "2026-10-25"
  },
  {
    name: "Whispering Swamp Shallot",
    thumbnailUrl: "assets/images/shallot.webp",
    description: "A delicate highland bronze shallot offering aromatic layers and subtle swamp flavor.",
    details: "A slender, tapered bulb with copper-toned skin. When the evening marsh winds blow through its dual angled stalks, it produces a low whistle that lulls swamp slugs to sleep.",
    createdDate: "2023-04-12",
    modifiedDate: "2025-11-01"
  },
  {
    name: "Slender Mud-Spring Scallion",
    thumbnailUrl: "assets/images/green-scallion.webp",
    description: "A crisp scallion cultivar with tall green stalks that flourishes along boggy spring runoff.",
    details: "Towering green stalks rising straight out of deep bog ooze. Highly flexible, aerodynamic, and used by Shrek as natural straws for high-viscosity snail slime.",
    createdDate: "2026-01-05",
    modifiedDate: "2026-11-04"
  }
];

async function rebuildDB() {
  const client = new MongoClient(MONGO_URL);
  try {
    await client.connect();
    const db = client.db(DB_NAME);
    const collection = db.collection(COLLECTION_NAME);

    await collection.deleteMany({});
    const result = await collection.insertMany(items);
    console.log(`Rebuilt ${DB_NAME}.${COLLECTION_NAME} with ${result.insertedCount} items.`);
  } finally {
    await client.close();
  }
}

rebuildDB().catch((err) => {
  console.error("Failed to rebuild database:", err);
  process.exit(1);
});
