require("dotenv").config();
const bcrypt = require("bcryptjs");
const { db, initDatabase } = require("./database");

initDatabase();

const adminEmail = process.env.ADMIN_EMAIL || "admin@company.local";
const adminPassword = process.env.ADMIN_PASSWORD || "Admin@123";

const existingAdmin = db.prepare("SELECT id FROM users WHERE email = ?").get(adminEmail);

if (!existingAdmin) {
  const passwordHash = bcrypt.hashSync(adminPassword, 10);
  db.prepare(
    "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'admin')"
  ).run("System Admin", adminEmail, passwordHash);
  console.log(`Admin user created: ${adminEmail}`);
} else {
  console.log(`Admin user already exists: ${adminEmail}`);
}

const psfCount = db.prepare("SELECT COUNT(*) AS count FROM psf_documents").get().count;
if (psfCount === 0) {
  const insertPSF = db.prepare(
    "INSERT INTO psf_documents (title, description, file_link) VALUES (?, ?, ?)"
  );
  insertPSF.run(
    "Employee Travel PSF",
    "Policy and standard form for official travel approvals.",
    "https://example.com/psf/travel"
  );
  insertPSF.run(
    "IT Asset Request PSF",
    "Standard process form for requesting IT assets.",
    "https://example.com/psf/asset"
  );
  console.log("Sample PSF records inserted.");
}

console.log("Seed complete.");