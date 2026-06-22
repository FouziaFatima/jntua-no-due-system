require("dotenv").config();

const crypto = require("crypto");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");
const PDFDocument = require("pdfkit");
const { MongoClient } = require("mongodb");

const app = express();
const PORT = process.env.PORT || 3001;
const MONGODB_URI = process.env.MONGODB_URI;
const DB_NAME = process.env.MONGODB_DB || "jntua_no_due";
const PUBLIC_APP_URL = process.env.PUBLIC_APP_URL || "";
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || PUBLIC_APP_URL || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const tokens = new Map();
let db;

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || !ALLOWED_ORIGINS.length || ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origin is not allowed by CORS"));
    },
    credentials: true
  })
);
app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false
  })
);
app.use(express.static(path.join(__dirname, "public")));

function getToday() {
  return new Date().toLocaleDateString("en-IN");
}

function getTimestamp() {
  return new Date().toLocaleString("en-IN");
}

function collection(name) {
  return db.collection(name);
}

function requiredEnv(name) {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : "";
}

function getOfficeUsers() {
  if (process.env.OFFICE_USERS_JSON) {
    try {
      const users = JSON.parse(process.env.OFFICE_USERS_JSON);
      return users.reduce((result, user) => {
        if (user.role && user.username && user.password) {
          result[user.role] = {
            username: String(user.username),
            password: String(user.password),
            role: String(user.role)
          };
        }
        return result;
      }, {});
    } catch (error) {
      console.error("OFFICE_USERS_JSON is invalid JSON.");
      return {};
    }
  }

  const roles = ["hostel", "college", "admin"];
  return roles.reduce((result, role) => {
    const prefix = role.toUpperCase();
    const username = requiredEnv(`${prefix}_USERNAME`);
    const password = requiredEnv(`${prefix}_PASSWORD`);
    if (username && password) {
      result[role] = { username, password, role };
    }
    return result;
  }, {});
}

function createToken(role) {
  const token = crypto.randomBytes(32).toString("hex");
  tokens.set(token, { role, expiresAt: Date.now() + 12 * 60 * 60 * 1000 });
  return token;
}

function requireRole(allowedRoles) {
  return (req, res, next) => {
    const header = req.headers.authorization || "";
    const token = header.replace("Bearer ", "");
    const session = tokens.get(token);

    if (!session || session.expiresAt < Date.now() || !allowedRoles.includes(session.role)) {
      tokens.delete(token);
      return res.status(401).json({ success: false, message: "Login required" });
    }

    req.userRole = session.role;
    next();
  };
}

function normalizeStudent(input) {
  return {
    regNo: String(input.regNo || "").trim().toUpperCase(),
    name: String(input.name || "").trim(),
    course: String(input.course || "").trim(),
    branch: String(input.branch || "").trim(),
    year: String(input.year || "").trim(),
    mobile: String(input.mobile || "").trim(),
    email: String(input.email || "").trim().toLowerCase(),
    hostelDue: Number(input.hostelDue || 0),
    collegeDue: Number(input.collegeDue || 0),
    updatedAt: new Date()
  };
}

function validateStudent(student) {
  const required = ["regNo", "name", "course", "branch", "year"];
  const missing = required.filter((field) => !student[field]);
  if (missing.length) {
    return `Missing required student fields: ${missing.join(", ")}`;
  }
  if (student.hostelDue < 0 || student.collegeDue < 0) {
    return "Due amounts cannot be negative";
  }
  return "";
}

async function nextApplicationId() {
  const counter = await collection("counters").findOneAndUpdate(
    { _id: "application" },
    { $inc: { value: 1 } },
    { upsert: true, returnDocument: "after" }
  );
  return `TMP${String(counter.value).padStart(4, "0")}`;
}

async function findApplication(identifier) {
  return collection("applications").findOne({
    $or: [{ id: identifier }, { regNo: identifier }]
  });
}

function updateFinalStatus(application) {
  if (application.hostelStatus === "Rejected" || application.collegeStatus === "Rejected") {
    application.finalStatus = "Rejected";
    return;
  }

  if (application.hostelStatus === "Approved" && application.collegeStatus === "Approved") {
    application.finalStatus = "Approved";
    application.message = "Temporary No-Due Certificate Approved";
    return;
  }

  application.finalStatus = "Pending";
}

async function buildDashboard() {
  const [total, approved, rejected, students, recent] = await Promise.all([
    collection("applications").countDocuments(),
    collection("applications").countDocuments({ finalStatus: "Approved" }),
    collection("applications").countDocuments({ finalStatus: "Rejected" }),
    collection("students").find({}).toArray(),
    collection("applications").find({}).sort({ createdAt: -1 }).limit(5).toArray()
  ]);

  return {
    total,
    approved,
    rejected,
    pending: total - approved - rejected,
    hostelDueCases: students.filter((student) => Number(student.hostelDue) > 0).length,
    collegeDueCases: students.filter((student) => Number(student.collegeDue) > 0).length,
    studentCount: students.length,
    recent
  };
}

async function handleLogin(req, res, forcedRole) {
  const { role, username, password } = req.body;
  const loginRole = forcedRole || role;
  const users = getOfficeUsers();
  const user = users[loginRole];

  if (!user) {
    return res.status(503).json({
      success: false,
      message: "Office login is not configured. Ask the administrator to set secure credentials."
    });
  }

  if (user.username !== username || user.password !== password) {
    return res.status(401).json({ success: false, message: "Invalid credentials" });
  }

  res.json({ success: true, role: user.role, token: createToken(user.role) });
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, database: Boolean(db), service: "jntua-no-due-api" });
});

app.post("/api/login", (req, res) => {
  handleLogin(req, res);
});

app.post("/api/logout", (req, res) => {
  const header = req.headers.authorization || "";
  tokens.delete(header.replace("Bearer ", ""));
  res.json({ success: true });
});

app.post("/api/hostel/login", (req, res) => handleLogin(req, res, "hostel"));
app.post("/api/college/login", (req, res) => handleLogin(req, res, "college"));

app.post("/api/student/login", async (req, res) => {
  const regNo = String(req.body.regNo || "").trim().toUpperCase();
  const student = await collection("students").findOne({ regNo }, { projection: { _id: 0 } });

  if (!student) {
    return res.status(404).json({ success: false, message: "Student not found" });
  }

  res.json({ success: true, student });
});

app.post("/api/apply", async (req, res) => {
  const { scholarType, reason, studentSignature, declarationAccepted } = req.body;
  const regNo = String(req.body.regNo || "").trim().toUpperCase();
  const student = await collection("students").findOne({ regNo });

  if (!student) {
    return res.status(404).json({ message: "Student not found" });
  }

  if (!scholarType || !reason || !studentSignature || !declarationAccepted) {
    return res.status(400).json({
      message: "Please complete the no-due application form before submitting"
    });
  }

  const existing = await collection("applications").findOne({ regNo, reason });
  if (existing) {
    return res.json(existing);
  }

  const now = new Date();
  const application = {
    id: await nextApplicationId(),
    regNo: student.regNo,
    name: student.name,
    course: student.course,
    branch: student.branch,
    year: student.year,
    mobile: student.mobile,
    email: student.email,
    scholarType,
    reason,
    appliedDate: getToday(),
    hostelStatus: "Pending",
    collegeStatus: "Pending",
    finalStatus: "Pending",
    hostelRemark: "",
    collegeRemark: "",
    studentSignature: String(studentSignature).trim(),
    declarationAccepted: Boolean(declarationAccepted),
    message: "Application submitted successfully. Waiting for approvals.",
    history: [
      {
        role: "Student",
        action: "Application Submitted",
        date: getTimestamp(),
        remark: reason
      }
    ],
    createdAt: now,
    updatedAt: now
  };

  await collection("applications").insertOne(application);
  res.json(application);
});

app.get("/api/status/:regNo", async (req, res) => {
  const regNo = String(req.params.regNo || "").trim().toUpperCase();
  const applications = await collection("applications")
    .find({ regNo }, { projection: { _id: 0 } })
    .sort({ createdAt: -1 })
    .toArray();

  if (!applications.length) {
    return res.status(404).json({ message: "No application found" });
  }

  res.json({ current: applications[0], applications });
});

app.get("/api/hostel/applications", requireRole(["hostel", "admin"]), async (req, res) => {
  const applications = await collection("applications").find({}, { projection: { _id: 0 } }).toArray();
  const students = await collection("students").find({}).toArray();
  const byRegNo = new Map(students.map((student) => [student.regNo, student]));
  res.json(applications.map((application) => ({
    ...application,
    hostelDue: Number(byRegNo.get(application.regNo)?.hostelDue || 0)
  })));
});

app.get("/api/college/applications", requireRole(["college", "admin"]), async (req, res) => {
  const applications = await collection("applications").find({}, { projection: { _id: 0 } }).toArray();
  const students = await collection("students").find({}).toArray();
  const byRegNo = new Map(students.map((student) => [student.regNo, student]));
  res.json(applications.map((application) => ({
    ...application,
    collegeDue: Number(byRegNo.get(application.regNo)?.collegeDue || 0)
  })));
});

async function officeAction(req, res, role) {
  const { id, regNo, action, remark } = req.body;
  const application = await findApplication(id || String(regNo || "").trim().toUpperCase());
  const student = application
    ? await collection("students").findOne({ regNo: application.regNo })
    : null;

  if (!application || !student) {
    return res.status(404).json({ message: "Application not found" });
  }

  const dueField = role === "hostel" ? "hostelDue" : "collegeDue";
  const statusField = role === "hostel" ? "hostelStatus" : "collegeStatus";
  const remarkField = role === "hostel" ? "hostelRemark" : "collegeRemark";
  const officeName = role === "hostel" ? "Hostel Office" : "College Office";

  if (action === "approve" && Number(student[dueField]) > 0) {
    return res.status(400).json({ message: `Pending ${officeName} Fee Rs.${student[dueField]}` });
  }

  if (!["approve", "reject"].includes(action)) {
    return res.status(400).json({ message: "Invalid action" });
  }

  application[statusField] = action === "approve" ? "Approved" : "Rejected";
  application[remarkField] = remark || (
    action === "approve"
      ? `No ${role} dues pending`
      : `${officeName} fee pending Rs.${student[dueField]}`
  );
  application.message = action === "approve" ? `${officeName} verification completed` : application[remarkField];
  application.history.push({
    role: officeName,
    action: action === "approve" ? "Approved" : "Rejected",
    date: getTimestamp(),
    remark: application[remarkField]
  });
  application.updatedAt = new Date();
  updateFinalStatus(application);

  const { _id, ...applicationUpdate } = application;
  await collection("applications").updateOne({ id: application.id }, { $set: applicationUpdate });
  res.json(application);
}

app.post("/api/hostel/action", requireRole(["hostel", "admin"]), (req, res) => officeAction(req, res, "hostel"));
app.post("/api/college/action", requireRole(["college", "admin"]), (req, res) => officeAction(req, res, "college"));

app.get("/api/dashboard", requireRole(["hostel", "college", "admin"]), async (req, res) => {
  res.json(await buildDashboard());
});

app.get("/api/admin/students", requireRole(["admin"]), async (req, res) => {
  const students = await collection("students")
    .find({}, { projection: { _id: 0 } })
    .sort({ regNo: 1 })
    .toArray();
  res.json(students);
});

app.post("/api/admin/students", requireRole(["admin"]), async (req, res) => {
  const student = normalizeStudent(req.body);
  const validationMessage = validateStudent(student);
  if (validationMessage) {
    return res.status(400).json({ message: validationMessage });
  }

  await collection("students").updateOne(
    { regNo: student.regNo },
    { $set: student, $setOnInsert: { createdAt: new Date() } },
    { upsert: true }
  );
  res.json({ success: true, student });
});

app.delete("/api/admin/students/:regNo", requireRole(["admin"]), async (req, res) => {
  const regNo = String(req.params.regNo || "").trim().toUpperCase();
  const activeApplication = await collection("applications").findOne({ regNo });
  if (activeApplication) {
    return res.status(409).json({ message: "Student has application history and cannot be removed." });
  }

  await collection("students").deleteOne({ regNo });
  res.json({ success: true });
});

app.get("/api/verify/:id", async (req, res) => {
  const application = await collection("applications").findOne(
    { id: req.params.id },
    { projection: { _id: 0 } }
  );

  if (!application) {
    return res.status(404).json({ valid: false, message: "Certificate or application not found" });
  }

  res.json({ valid: application.finalStatus === "Approved", application });
});

app.get("/api/certificate/:id", async (req, res) => {
  const application = await collection("applications").findOne({ id: req.params.id });

  if (!application) {
    return res.status(404).send("Application not found");
  }

  if (application.finalStatus !== "Approved") {
    return res.status(400).send("Certificate is available only after final approval");
  }

  const appUrl = PUBLIC_APP_URL || `${req.protocol}://${req.get("host")}`;
  const verifyUrl = `${appUrl.replace(/\/$/, "")}/verify.html?id=${application.id}`;
  const doc = new PDFDocument({ size: "A4", margin: 50 });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${application.id}-temporary-no-due.pdf"`);

  doc.pipe(res);
  doc.rect(35, 35, 525, 770).stroke("#0f3d91");
  doc.fontSize(16).fillColor("#0f3d91").text("JNTUA COLLEGE OF ENGINEERING", { align: "center" });
  doc.fontSize(11).fillColor("#333333").text("Ananthapuramu", { align: "center" });
  doc.moveDown(1);
  doc.fontSize(18).fillColor("#111111").text("TEMPORARY NO-DUE CERTIFICATE", {
    align: "center",
    underline: true
  });
  doc.moveDown(2);
  doc.fontSize(11).fillColor("#111111");
  doc.text(`Application ID: ${application.id}`);
  doc.text(`Name: ${application.name}`);
  doc.text(`Registration Number: ${application.regNo}`);
  doc.text(`Course: ${application.course}`);
  doc.text(`Branch: ${application.branch}`);
  doc.text(`Year: ${application.year}`);
  doc.text(`Student Type: ${application.scholarType}`);
  doc.text(`Purpose: ${application.reason}`);
  doc.text(`Applied Date: ${application.appliedDate}`);
  doc.text(`Student Signature: ${application.studentSignature || application.name}`);
  doc.moveDown(1);
  doc.text("This is to certify that the above student has completed hostel and college office verification for the requested temporary no-due certificate.");
  doc.moveDown(1);
  doc.text(`Hostel Status: ${application.hostelStatus}`);
  doc.text(`College Status: ${application.collegeStatus}`);
  doc.text(`Final Status: ${application.finalStatus}`);
  doc.moveDown(1);
  doc.fontSize(10).fillColor("#0f3d91").text(`Verification Link: ${verifyUrl}`);
  doc.moveDown(5);
  doc.fillColor("#111111").fontSize(11).text("Principal / Authorized Signature", { align: "right" });
  doc.end();
});

async function start() {
  if (!MONGODB_URI) {
    throw new Error("MONGODB_URI is required. Create a MongoDB Atlas cluster and set the connection string.");
  }

  const client = new MongoClient(MONGODB_URI);
  await client.connect();
  db = client.db(DB_NAME);
  await Promise.all([
    collection("students").createIndex({ regNo: 1 }, { unique: true }),
    collection("applications").createIndex({ id: 1 }, { unique: true }),
    collection("applications").createIndex({ regNo: 1 }),
    collection("counters").updateOne({ _id: "application" }, { $setOnInsert: { value: 0 } }, { upsert: true })
  ]);

  app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
  });
}

start().catch((error) => {
  console.error(error);
  process.exit(1);
});
