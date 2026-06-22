const page = document.body.dataset.page;
const API_BASE_URL = (
  window.JNTUA_CONFIG?.API_BASE_URL ||
  localStorage.getItem("jntua_api_base_url") ||
  ""
).replace(/\/$/, "");

function apiUrl(url) {
  return `${API_BASE_URL}${url}`;
}

function tokenKey(role) {
  return `jntua_token_${role}`;
}

function getToken(role) {
  return localStorage.getItem(tokenKey(role));
}

function getAuthToken(role) {
  return getToken(role) || getToken("admin");
}

function setToken(role, token) {
  localStorage.setItem(tokenKey(role), token);
}

function clearToken(role) {
  localStorage.removeItem(tokenKey(role));
}

function money(value) {
  return `Rs.${Number(value || 0).toLocaleString("en-IN")}`;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  }[char]));
}

function e(value) {
  return escapeHtml(value);
}

function badge(status) {
  return `<span class="badge ${e(status)}">${e(status)}</span>`;
}

function alertBox(message, type = "info") {
  return `<div class="alert ${type === "error" ? "error" : ""}">${message}</div>`;
}

async function api(url, options = {}, role) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };

  if (role && getAuthToken(role)) {
    headers.Authorization = `Bearer ${getAuthToken(role)}`;
  }

  const response = await fetch(apiUrl(url), {
    ...options,
    headers
  });

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    throw new Error(data.message || data || "Request failed");
  }

  return data;
}

function requireLogin(role) {
  if (!getAuthToken(role)) {
    window.location.href = `${role}-login.html`;
    return false;
  }
  return true;
}

function initLogin() {
  const role = document.body.dataset.role;
  const next = document.body.dataset.next;
  const loginBtn = document.getElementById("loginBtn");

  loginBtn.addEventListener("click", async () => {
    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;
    const message = document.getElementById("loginMessage");
    message.innerHTML = "";

    try {
      const data = await api("/api/login", {
        method: "POST",
        body: JSON.stringify({ role, username, password })
      });
      setToken(role, data.token);
      window.location.href = next;
    } catch (error) {
      message.innerHTML = alertBox(error.message, "error");
    }
  });
}

let currentStudent = null;

function initStudent() {
  document.getElementById("studentLoginBtn").addEventListener("click", loginStudent);
}

async function loginStudent() {
  const regNo = document.getElementById("regNo").value.trim();
  const message = document.getElementById("studentMessage");
  message.innerHTML = "";

  if (!regNo) {
    message.innerHTML = alertBox("Please enter registration number.", "error");
    return;
  }

  try {
    const data = await api("/api/student/login", {
      method: "POST",
      body: JSON.stringify({ regNo })
    });
    currentStudent = data.student;
    renderStudentDashboard(data.student);
    await loadStudentStatus();
  } catch (error) {
    message.innerHTML = alertBox(error.message, "error");
  }
}

function renderStudentDashboard(student) {
  document.getElementById("studentLoginCard").classList.add("hidden");
  const dashboard = document.getElementById("studentDashboard");
  dashboard.classList.remove("hidden");
  dashboard.innerHTML = `
    <section class="grid grid-4">
      <div class="card stat-card"><h3>Hostel Due</h3><div class="stat-number">${money(student.hostelDue)}</div></div>
      <div class="card stat-card pending"><h3>College Due</h3><div class="stat-number">${money(student.collegeDue)}</div></div>
      <div class="card stat-card approved"><h3>Course</h3><div class="stat-number">${e(student.course)}</div></div>
      <div class="card stat-card rejected"><h3>Year</h3><div class="stat-number">${e(student.year)}</div></div>
    </section>

    <section class="grid grid-2" style="margin-top: 22px;">
      <div class="card">
        <h2>Student Information</h2>
        <p><strong>Name:</strong> ${e(student.name)}</p>
        <p><strong>Registration No:</strong> ${e(student.regNo)}</p>
        <p><strong>Branch:</strong> ${e(student.branch)}</p>
        <p><strong>Mobile:</strong> ${e(student.mobile)}</p>
        <p><strong>Email:</strong> ${e(student.email)}</p>
      </div>

      <div class="card no-due-form-card">
        <div class="form-paper">
          <div class="form-head">
            <img src="images/jntua-logo.png" alt="JNTUA Logo">
            <h2>JNTUA COLLEGE OF ENGINEERING (Autonomous), ANANTHAPURAMU</h2>
            <h3>TEMPORARY NO DUES CERTIFICATE</h3>
            <p>
              For obtaining Marks Memos up to IV Year I semester for B.Tech.,
              III Year I semester for MCA and I & II semester for M.Tech.
            </p>
          </div>

          <div class="form-lines">
            <p><strong>Name:</strong> <span>${e(student.name)}</span></p>
            <p><strong>Admission No.:</strong> <span>${e(student.regNo)}</span></p>
            <p><strong>Course:</strong> <span>${e(student.course)}</span></p>
            <p><strong>Branch:</strong> <span>${e(student.branch)}</span></p>
            <p><strong>Year of Study:</strong> <span>${e(student.year)}</span></p>
          </div>

          <div class="grid grid-2">
            <div>
              <label for="reason">Marks Memo / Purpose Required</label>
              <select id="reason">
                <option value="">Select purpose</option>
                <option value="I Semester Marks Memo">I Semester Marks Memo</option>
                <option value="II Semester Marks Memo">II Semester Marks Memo</option>
                <option value="III Semester Marks Memo">III Semester Marks Memo</option>
                <option value="IV Semester Marks Memo">IV Semester Marks Memo</option>
                <option value="Original Degree Certificate">Original Degree Certificate</option>
                <option value="Transfer Certificate">Transfer Certificate</option>
              </select>
            </div>
            <div>
              <label for="scholarType">Day Scholar / Hosteller</label>
              <select id="scholarType">
                <option value="">Select student type</option>
                <option value="Day Scholar">Day Scholar</option>
                <option value="Hosteller">Hosteller</option>
              </select>
            </div>
          </div>

          <table class="form-table">
            <thead>
              <tr>
                <th>S.No.</th>
                <th>Office</th>
                <th>Office Authorized to issue No dues certificate</th>
                <th>Signature of the Officer with seal</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>1</td>
                <td>College Office</td>
                <td>Assistant Registrar (Accounts)</td>
                <td class="seal-cell">For office use</td>
              </tr>
              <tr>
                <td>2</td>
                <td>Hostel Office</td>
                <td>O.I.C. of Hostels</td>
                <td class="seal-cell">Day Scholar / Hosteller</td>
              </tr>
            </tbody>
          </table>

          <div class="signature-area">
            <label for="studentSignature">Signature of the Student</label>
            <input id="studentSignature" value="${e(student.name)}" placeholder="Type your full name">
            <label class="check-line">
              <input id="declarationAccepted" type="checkbox">
              I confirm that the above details are correct and request temporary no-due approval.
            </label>
          </div>
        </div>

        <button class="button success" id="applyBtn">Submit No-Due Application</button>
        <div id="applyMessage"></div>
      </div>
    </section>

    <section id="statusArea" style="margin-top: 22px;"></section>
  `;

  document.getElementById("applyBtn").addEventListener("click", applyNoDue);
}

async function applyNoDue() {
  const message = document.getElementById("applyMessage");
  message.innerHTML = "";

  try {
    const data = await api("/api/apply", {
      method: "POST",
      body: JSON.stringify({
        regNo: currentStudent.regNo,
        scholarType: document.getElementById("scholarType").value,
        reason: document.getElementById("reason").value,
        studentSignature: document.getElementById("studentSignature").value.trim(),
        declarationAccepted: document.getElementById("declarationAccepted").checked
      })
    });
    message.innerHTML = alertBox(data.message || "Application submitted.");
    await loadStudentStatus();
  } catch (error) {
    message.innerHTML = alertBox(error.message, "error");
  }
}

async function loadStudentStatus() {
  if (!currentStudent) return;

  try {
    const data = await api(`/api/status/${currentStudent.regNo}`);
    const current = data.current;
    const rows = data.applications.map((application) => `
      <tr>
        <td>${e(application.id)}<br><span class="muted">${e(application.appliedDate)}</span></td>
        <td>${e(application.reason)}</td>
        <td>${badge(application.hostelStatus)}</td>
        <td>${badge(application.collegeStatus)}</td>
        <td>${badge(application.finalStatus)}</td>
        <td>
          ${application.finalStatus === "Approved"
            ? `<a class="button success" href="${apiUrl(`/api/certificate/${application.id}`)}">Download PDF</a>`
            : e(application.message)}
        </td>
      </tr>
    `).join("");

    document.getElementById("statusArea").innerHTML = `
      <div class="card">
        <h2>Current Application Progress</h2>
        <div class="grid grid-3">
          <div>${badge(current.hostelStatus)}<p class="muted">Hostel Verification</p></div>
          <div>${badge(current.collegeStatus)}<p class="muted">College Verification</p></div>
          <div>${badge(current.finalStatus)}<p class="muted">Final Status</p></div>
        </div>
        <h3>History Timeline</h3>
        <ul class="timeline">
          ${current.history.map((item) => `
            <li>
              <strong>${e(item.role)}: ${e(item.action)}</strong>
              <span class="muted">${e(item.date)}</span>
              <p>${e(item.remark || "")}</p>
            </li>
          `).join("")}
        </ul>
      </div>

      <div class="card" style="margin-top: 22px;">
        <h2>Application History</h2>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Application</th>
                <th>Purpose</th>
                <th>Hostel</th>
                <th>College</th>
                <th>Final</th>
                <th>Certificate</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    `;
  } catch (error) {
    document.getElementById("statusArea").innerHTML = "";
  }
}

let officeApplications = [];

function initOffice() {
  const role = document.body.dataset.role;
  if (!requireLogin(role)) return;

  document.getElementById("logoutBtn").addEventListener("click", () => logout(role));
  document.getElementById("refreshBtn").addEventListener("click", () => loadOffice(role));
  document.getElementById("search").addEventListener("input", () => renderOffice(role));
  document.getElementById("filter").addEventListener("change", () => renderOffice(role));
  loadOffice(role);
}

async function logout(role) {
  try {
    await api("/api/logout", { method: "POST", body: "{}" }, role);
  } catch (error) {
    // Local logout is enough if the server token has already expired.
  }
  clearToken(role);
  window.location.href = `${role}-login.html`;
}

async function loadOffice(role) {
  try {
    renderStats(await api("/api/dashboard", {}, role));
    officeApplications = await api(`/api/${role}/applications`, {}, role);
    renderOffice(role);
  } catch (error) {
    clearToken(role);
    window.location.href = `${role}-login.html`;
  }
}

function renderStats(data) {
  document.getElementById("dashboardStats").innerHTML = `
    <div class="card stat-card"><h3>Total</h3><div class="stat-number">${data.total}</div></div>
    <div class="card stat-card pending"><h3>Pending</h3><div class="stat-number">${data.pending}</div></div>
    <div class="card stat-card approved"><h3>Approved</h3><div class="stat-number">${data.approved}</div></div>
    <div class="card stat-card rejected"><h3>Rejected</h3><div class="stat-number">${data.rejected}</div></div>
  `;
}

function renderOffice(role) {
  const search = document.getElementById("search").value.toLowerCase();
  const filter = document.getElementById("filter").value;
  const dueField = role === "hostel" ? "hostelDue" : "collegeDue";
  const statusField = role === "hostel" ? "hostelStatus" : "collegeStatus";
  const remarkField = role === "hostel" ? "hostelRemark" : "collegeRemark";

  const rows = officeApplications
    .filter((application) => {
      const searchMatch = `${application.regNo} ${application.name}`.toLowerCase().includes(search);
      const filterMatch = filter === "All" || application[statusField] === filter;
      return searchMatch && filterMatch;
    })
    .map((application) => `
      <tr>
        <td>${e(application.id)}<br><span class="muted">${e(application.appliedDate)}</span></td>
        <td><strong>${e(application.name)}</strong><br>${e(application.regNo)}<br><span class="muted">${e(application.course)} - ${e(application.branch)}</span></td>
        <td>${e(application.reason)}</td>
        <td>${money(application[dueField])}</td>
        <td>${badge(application[statusField])}</td>
        <td>
          <textarea id="remark-${e(application.id)}" placeholder="Add approval or rejection remark">${e(application[remarkField] || "")}</textarea>
        </td>
        <td>
          <button class="button success" onclick="officeAction('${role}', '${application.id}', 'approve')">Approve</button>
          <button class="button danger" onclick="officeAction('${role}', '${application.id}', 'reject')" style="margin-top: 8px;">Reject</button>
        </td>
      </tr>
    `).join("");

  document.getElementById("applicationTable").innerHTML = rows || `
    <tr><td colspan="7">No applications found.</td></tr>
  `;
}

async function officeAction(role, id, action) {
  const remark = document.getElementById(`remark-${id}`).value.trim();

  try {
    await api(`/api/${role}/action`, {
      method: "POST",
      body: JSON.stringify({ id, action, remark })
    }, role);
    await loadOffice(role);
  } catch (error) {
    alert(error.message);
  }
}

function initAdmin() {
  const role = "admin";
  if (!requireLogin(role)) return;

  document.getElementById("logoutBtn").addEventListener("click", () => logout(role));
  document.getElementById("saveStudentBtn").addEventListener("click", saveStudent);
  document.getElementById("refreshStudentsBtn").addEventListener("click", loadStudents);
  loadAdmin();
  loadStudents();
}

async function loadAdmin() {
  try {
    const data = await api("/api/dashboard", {}, "admin");
    renderStats(data);
    document.getElementById("dueStats").innerHTML = `
      <p><strong>Students with hostel due:</strong> ${data.hostelDueCases}</p>
      <p><strong>Students with college due:</strong> ${data.collegeDueCases}</p>
      <p><strong>Total students:</strong> ${data.studentCount || 0}</p>
      <p class="muted">This helps offices identify why applications may be rejected.</p>
    `;
    document.getElementById("recentApplications").innerHTML = data.recent.length
      ? data.recent.map((item) => `
          <p><strong>${e(item.id)}</strong> - ${e(item.name)}<br>
          <span class="muted">${e(item.reason)}</span><br>${badge(item.finalStatus)}</p>
        `).join("")
      : "<p>No applications yet.</p>";
  } catch (error) {
    clearToken("admin");
    window.location.href = "admin-login.html";
  }
}

async function saveStudent() {
  const fields = ["regNo", "name", "course", "branch", "year", "mobile", "email", "hostelDue", "collegeDue"];
  const student = fields.reduce((result, field) => {
    result[field] = document.getElementById(`student-${field}`).value.trim();
    return result;
  }, {});
  const message = document.getElementById("studentAdminMessage");
  message.innerHTML = "";

  try {
    await api("/api/admin/students", {
      method: "POST",
      body: JSON.stringify(student)
    }, "admin");
    message.innerHTML = alertBox("Student record saved.");
    fields.forEach((field) => {
      document.getElementById(`student-${field}`).value = "";
    });
    await Promise.all([loadAdmin(), loadStudents()]);
  } catch (error) {
    message.innerHTML = alertBox(error.message, "error");
  }
}

async function loadStudents() {
  const table = document.getElementById("studentTable");
  try {
    const students = await api("/api/admin/students", {}, "admin");
    table.innerHTML = students.length
      ? students.map((student) => `
          <tr>
            <td><strong>${e(student.regNo)}</strong><br>${e(student.name)}</td>
            <td>${e(student.course)}<br><span class="muted">${e(student.branch)}</span></td>
            <td>${e(student.year)}</td>
            <td>${e(student.mobile || "")}<br><span class="muted">${e(student.email || "")}</span></td>
            <td>${money(student.hostelDue)}</td>
            <td>${money(student.collegeDue)}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="6">No students are stored yet. Add the first verified student record above.</td></tr>`;
  } catch (error) {
    table.innerHTML = `<tr><td colspan="6">${error.message}</td></tr>`;
  }
}

function initVerify() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  const input = document.getElementById("verifyId");
  const button = document.getElementById("verifyBtn");

  if (id) {
    input.value = id;
    verifyCertificate();
  }

  button.addEventListener("click", verifyCertificate);
}

async function verifyCertificate() {
  const id = document.getElementById("verifyId").value.trim();
  const result = document.getElementById("verifyResult");

  if (!id) {
    result.innerHTML = alertBox("Please enter application ID.", "error");
    return;
  }

  try {
    const data = await api(`/api/verify/${id}`);
    const application = data.application;
    result.innerHTML = `
      <div class="card" style="margin-top: 18px;">
        <h2>${data.valid ? "Valid Approved Certificate" : "Application Found"}</h2>
        <p><strong>Application ID:</strong> ${e(application.id)}</p>
        <p><strong>Name:</strong> ${e(application.name)}</p>
        <p><strong>Registration No:</strong> ${e(application.regNo)}</p>
        <p><strong>Purpose:</strong> ${e(application.reason)}</p>
        <p><strong>Final Status:</strong> ${badge(application.finalStatus)}</p>
        ${application.finalStatus === "Approved"
          ? `<a class="button success" href="${apiUrl(`/api/certificate/${application.id}`)}">Download Certificate</a>`
          : "<p class='muted'>Certificate download is available only after final approval.</p>"}
      </div>
    `;
  } catch (error) {
    result.innerHTML = alertBox(error.message, "error");
  }
}

if (page === "login") initLogin();
if (page === "student") initStudent();
if (page === "office") initOffice();
if (page === "admin") initAdmin();
if (page === "verify") initVerify();
