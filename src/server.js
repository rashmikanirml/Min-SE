require("dotenv").config();
const path = require("path");
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const methodOverride = require("method-override");
const bcrypt = require("bcryptjs");
const { db, initDatabase } = require("./database");
const { isEmailEnabled, sendRequestStatusEmail } = require("./mailer");

const app = express();
const port = process.env.PORT || 3000;

initDatabase();

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "..", "views"));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(methodOverride("_method"));
app.use(express.static(path.join(__dirname, "..", "public")));

app.use(
  session({
    store: new SQLiteStore({ db: "sessions.db", dir: path.join(__dirname, "..", "data") }),
    secret: process.env.SESSION_SECRET || "change_this_secret",
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 8 },
  })
);

app.use((req, res, next) => {
  res.locals.currentUser = req.session.user || null;
  next();
});

function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.redirect("/login");
  }
  return next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== "admin") {
    return res.status(403).send("Access denied");
  }
  return next();
}

function timeOverlaps(startA, endA, startB, endB) {
  return startA < endB && startB < endA;
}

function toStatusMap(rows) {
  const base = {
    Pending: 0,
    Approved: 0,
    Rejected: 0,
    Completed: 0,
  };
  rows.forEach((row) => {
    base[row.status] = row.count;
  });
  return base;
}

app.get("/", (req, res) => {
  if (!req.session.user) {
    return res.redirect("/login");
  }
  if (req.session.user.role === "admin") {
    return res.redirect("/admin");
  }
  return res.redirect("/dashboard");
});

app.get("/register", (req, res) => {
  res.render("register", { error: null });
});

app.post("/register", (req, res) => {
  const { fullName, email, password } = req.body;
  if (!fullName || !email || !password) {
    return res.render("register", { error: "All fields are required." });
  }

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(email.trim().toLowerCase());
  if (existing) {
    return res.render("register", { error: "Email already registered." });
  }

  const passwordHash = bcrypt.hashSync(password, 10);
  db.prepare(
    "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, 'employee')"
  ).run(fullName.trim(), email.trim().toLowerCase(), passwordHash);

  return res.redirect("/login");
});

app.get("/login", (req, res) => {
  res.render("login", { error: null });
});

app.post("/login", (req, res) => {
  const { email, password } = req.body;
  const user = db
    .prepare("SELECT id, full_name, email, password_hash, role FROM users WHERE email = ?")
    .get((email || "").trim().toLowerCase());

  if (!user || !bcrypt.compareSync(password || "", user.password_hash)) {
    return res.render("login", { error: "Invalid email or password." });
  }

  req.session.user = {
    id: user.id,
    fullName: user.full_name,
    email: user.email,
    role: user.role,
  };

  if (user.role === "admin") {
    return res.redirect("/admin");
  }
  return res.redirect("/dashboard");
});

app.post("/logout", requireAuth, (req, res) => {
  req.session.destroy(() => {
    res.redirect("/login");
  });
});

app.get("/dashboard", requireAuth, (req, res) => {
  if (req.session.user.role === "admin") {
    return res.redirect("/admin");
  }
  res.render("dashboard");
});

app.get("/psf", requireAuth, (req, res) => {
  const psfDocuments = db
    .prepare("SELECT id, title, description, file_link, created_at FROM psf_documents ORDER BY created_at DESC")
    .all();
  res.render("psf", { psfDocuments });
});

app.get("/toner/new", requireAuth, (req, res) => {
  res.render("toner_new", { error: null });
});

app.post("/toner", requireAuth, (req, res) => {
  const { printerModel, tonerType, quantity, notes } = req.body;
  if (!printerModel || !tonerType || !quantity) {
    return res.render("toner_new", { error: "Printer model, toner type and quantity are required." });
  }

  db.prepare(
    `INSERT INTO toner_requests (user_id, printer_model, toner_type, quantity, notes)
     VALUES (?, ?, ?, ?, ?)`
  ).run(req.session.user.id, printerModel.trim(), tonerType.trim(), Number(quantity), (notes || "").trim());

  return res.redirect("/toner/my");
});

app.get("/toner/my", requireAuth, (req, res) => {
  const requests = db
    .prepare(
      `SELECT id, printer_model, toner_type, quantity, notes, status, admin_comment, created_at
       FROM toner_requests
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
    .all(req.session.user.id);
  res.render("toner_my", { requests });
});

app.get("/meeting-links/new", requireAuth, (req, res) => {
  res.render("meeting_new", { error: null });
});

app.post("/meeting-links", requireAuth, (req, res) => {
  const { meetingTitle, purpose, meetingDate, startTime, endTime, participants, platform, notes } = req.body;
  if (!meetingTitle || !meetingDate || !startTime || !endTime || !participants || !platform) {
    return res.render("meeting_new", { error: "Please fill all required fields." });
  }
  if (startTime >= endTime) {
    return res.render("meeting_new", { error: "End time must be after start time." });
  }

  db.prepare(
    `INSERT INTO meeting_link_requests
     (user_id, meeting_title, purpose, meeting_date, start_time, end_time, participants, platform, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    req.session.user.id,
    meetingTitle.trim(),
    (purpose || "").trim(),
    meetingDate,
    startTime,
    endTime,
    Number(participants),
    platform.trim(),
    (notes || "").trim()
  );

  return res.redirect("/meeting-links/my");
});

app.get("/meeting-links/my", requireAuth, (req, res) => {
  const requests = db
    .prepare(
      `SELECT id, meeting_title, meeting_date, start_time, end_time, platform, participants,
              status, admin_comment, created_at
       FROM meeting_link_requests
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
    .all(req.session.user.id);
  res.render("meeting_my", { requests });
});

app.get("/conference/new", requireAuth, (req, res) => {
  res.render("conference_new", { error: null });
});

app.post("/conference", requireAuth, (req, res) => {
  const { bookingTitle, purpose, bookingDate, startTime, endTime, attendees } = req.body;
  if (!bookingTitle || !bookingDate || !startTime || !endTime || !attendees) {
    return res.render("conference_new", { error: "Please fill all required fields." });
  }
  if (startTime >= endTime) {
    return res.render("conference_new", { error: "End time must be after start time." });
  }

  const existing = db
    .prepare(
      `SELECT start_time, end_time
       FROM conference_bookings
       WHERE booking_date = ? AND status = 'Booked'`
    )
    .all(bookingDate);

  const overlap = existing.some((slot) => timeOverlaps(startTime, endTime, slot.start_time, slot.end_time));
  if (overlap) {
    return res.render("conference_new", {
      error: "Conference hall is already booked for the selected time range.",
    });
  }

  db.prepare(
    `INSERT INTO conference_bookings (user_id, booking_title, purpose, booking_date, start_time, end_time, attendees)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    req.session.user.id,
    bookingTitle.trim(),
    (purpose || "").trim(),
    bookingDate,
    startTime,
    endTime,
    Number(attendees)
  );

  return res.redirect("/conference/my");
});

app.get("/conference/my", requireAuth, (req, res) => {
  const bookings = db
    .prepare(
      `SELECT id, booking_title, purpose, booking_date, start_time, end_time, attendees, status, created_at
       FROM conference_bookings
       WHERE user_id = ?
       ORDER BY booking_date DESC, start_time DESC`
    )
    .all(req.session.user.id);

  res.render("conference_my", { bookings });
});

app.get("/admin", requireAuth, requireAdmin, (req, res) => {
  const tonerCount = db.prepare("SELECT COUNT(*) AS count FROM toner_requests WHERE status = 'Pending'").get().count;
  const meetingCount = db
    .prepare("SELECT COUNT(*) AS count FROM meeting_link_requests WHERE status = 'Pending'")
    .get().count;

  const totalEmployees = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'employee'").get().count;
  const totalPSF = db.prepare("SELECT COUNT(*) AS count FROM psf_documents").get().count;
  const totalBookings = db.prepare("SELECT COUNT(*) AS count FROM conference_bookings").get().count;

  const tonerByStatus = toStatusMap(
    db.prepare("SELECT status, COUNT(*) AS count FROM toner_requests GROUP BY status").all()
  );
  const meetingByStatus = toStatusMap(
    db.prepare("SELECT status, COUNT(*) AS count FROM meeting_link_requests GROUP BY status").all()
  );

  res.render("admin_dashboard", {
    tonerCount,
    meetingCount,
    totalEmployees,
    totalPSF,
    totalBookings,
    tonerByStatus,
    meetingByStatus,
    emailEnabled: isEmailEnabled(),
  });
});

app.get("/admin/psf", requireAuth, requireAdmin, (req, res) => {
  const psfDocuments = db
    .prepare("SELECT id, title, description, file_link, created_at FROM psf_documents ORDER BY created_at DESC")
    .all();
  res.render("admin_psf", { psfDocuments, error: null });
});

app.post("/admin/psf", requireAuth, requireAdmin, (req, res) => {
  const { title, description, fileLink } = req.body;
  if (!title || !fileLink) {
    const psfDocuments = db
      .prepare("SELECT id, title, description, file_link, created_at FROM psf_documents ORDER BY created_at DESC")
      .all();
    return res.render("admin_psf", { psfDocuments, error: "Title and file link are required." });
  }

  db.prepare("INSERT INTO psf_documents (title, description, file_link) VALUES (?, ?, ?)").run(
    title.trim(),
    (description || "").trim(),
    fileLink.trim()
  );
  return res.redirect("/admin/psf");
});

app.post("/admin/psf/:id/update", requireAuth, requireAdmin, (req, res) => {
  const psfId = Number(req.params.id);
  const { title, description, fileLink } = req.body;

  if (!title || !fileLink) {
    return res.redirect("/admin/psf");
  }

  db.prepare("UPDATE psf_documents SET title = ?, description = ?, file_link = ? WHERE id = ?").run(
    title.trim(),
    (description || "").trim(),
    fileLink.trim(),
    psfId
  );

  return res.redirect("/admin/psf");
});

app.post("/admin/psf/:id/delete", requireAuth, requireAdmin, (req, res) => {
  const psfId = Number(req.params.id);
  db.prepare("DELETE FROM psf_documents WHERE id = ?").run(psfId);
  return res.redirect("/admin/psf");
});

app.get("/admin/toner", requireAuth, requireAdmin, (req, res) => {
  const requests = db
    .prepare(
      `SELECT tr.id, u.full_name, u.email, tr.printer_model, tr.toner_type, tr.quantity, tr.notes,
              tr.status, tr.admin_comment, tr.created_at
       FROM toner_requests tr
       JOIN users u ON tr.user_id = u.id
       ORDER BY tr.created_at DESC`
    )
    .all();
  res.render("admin_toner", { requests });
});

app.post("/admin/toner/:id/status", requireAuth, requireAdmin, async (req, res) => {
  const requestId = Number(req.params.id);
  const { status, adminComment } = req.body;

  const request = db
    .prepare(
      `SELECT tr.id, tr.status AS old_status, u.email, u.full_name
       FROM toner_requests tr
       JOIN users u ON tr.user_id = u.id
       WHERE tr.id = ?`
    )
    .get(requestId);

  db.prepare(
    `UPDATE toner_requests
     SET status = ?, admin_comment = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(status, (adminComment || "").trim(), requestId);

  if (request && status !== request.old_status) {
    try {
      await sendRequestStatusEmail({
        to: request.email,
        employeeName: request.full_name,
        requestType: "Toner",
        requestId,
        status,
        adminComment: (adminComment || "").trim(),
      });
    } catch (error) {
      console.error("Email notification failed (toner):", error.message);
    }
  }

  res.redirect("/admin/toner");
});

app.get("/admin/meeting-links", requireAuth, requireAdmin, (req, res) => {
  const requests = db
    .prepare(
      `SELECT mlr.id, u.full_name, u.email, mlr.meeting_title, mlr.purpose, mlr.meeting_date,
              mlr.start_time, mlr.end_time, mlr.participants, mlr.platform, mlr.notes,
              mlr.status, mlr.admin_comment, mlr.created_at
       FROM meeting_link_requests mlr
       JOIN users u ON mlr.user_id = u.id
       ORDER BY mlr.created_at DESC`
    )
    .all();
  res.render("admin_meeting", { requests });
});

app.post("/admin/meeting-links/:id/status", requireAuth, requireAdmin, async (req, res) => {
  const requestId = Number(req.params.id);
  const { status, adminComment } = req.body;

  const request = db
    .prepare(
      `SELECT mlr.id, mlr.status AS old_status, u.email, u.full_name
       FROM meeting_link_requests mlr
       JOIN users u ON mlr.user_id = u.id
       WHERE mlr.id = ?`
    )
    .get(requestId);

  db.prepare(
    `UPDATE meeting_link_requests
     SET status = ?, admin_comment = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`
  ).run(status, (adminComment || "").trim(), requestId);

  if (request && status !== request.old_status) {
    try {
      await sendRequestStatusEmail({
        to: request.email,
        employeeName: request.full_name,
        requestType: "Meeting Link",
        requestId,
        status,
        adminComment: (adminComment || "").trim(),
      });
    } catch (error) {
      console.error("Email notification failed (meeting):", error.message);
    }
  }

  res.redirect("/admin/meeting-links");
});

app.listen(port, () => {
  console.log(`Office Service Portal running at http://localhost:${port}`);
});