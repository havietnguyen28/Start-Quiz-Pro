import { db, auth } from "./firebase-config.js";
import {
  collection, addDoc, getDocs, doc, getDoc,
  updateDoc, deleteDoc, serverTimestamp, query, orderBy
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

// =====================
// UTILS
// =====================
import { getAuth, signInWithEmailAndPassword, signOut }
from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";

function showView(id) {
  document.querySelectorAll(".view").forEach(v => {
    v.classList.remove("active");
    v.classList.add("hidden");
  });
  const el = document.getElementById(id);
  el.classList.remove("hidden");
  el.classList.add("active");
  window.scrollTo(0, 0);
}

function toast(msg, dur = 2500) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add("hidden"), dur);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

// =====================
// HOME
// =====================
async function renderExamSelect() {
  const select = document.getElementById("examSelect");
  select.innerHTML = `<option value="">-- Chọn đề thi --</option>`;
  try {
    const snap = await getDocs(collection(db, "exams"));
    if (snap.empty) {
      select.innerHTML = `<option value="">-- Chưa có đề nào --</option>`;
      return;
    }
    snap.forEach(d => {
      const data = d.data();
      select.add(new Option(data.title || d.id, d.id));
    });

    // fill leaderboard filter too
    const lbFilter = document.getElementById("lbExamFilter");
    if (lbFilter) {
      lbFilter.innerHTML = `<option value="">-- Tất cả đề --</option>`;
      snap.forEach(d => {
        lbFilter.add(new Option(d.data().title || d.id, d.id));
      });
    }
  } catch (e) {
    select.innerHTML = `<option value="">-- Lỗi kết nối Firebase --</option>`;
  }
}

async function renderHomeExamInfo(examId) {
  const box = document.getElementById("homeExamInfo");
  if (!examId) { box.innerHTML = ""; box.classList.add("hidden"); return; }
  const snap = await getDoc(doc(db, "exams", examId));
  if (!snap.exists()) { box.classList.add("hidden"); return; }
  const d = snap.data();
  const qSnap = await getDocs(collection(db, "exams", examId, "questions"));
  box.innerHTML = `📋 <b>${escapeHtml(d.title)}</b>${d.creator ? " — " + escapeHtml(d.creator) : ""}<br>${d.description ? escapeHtml(d.description) + "<br>" : ""}<span>📝 ${qSnap.size} câu hỏi${Number(d.timeLimitMinutes) > 0 ? ` · ⏱ ${Number(d.timeLimitMinutes)} phút` : ""}</span>`;
  box.classList.remove("hidden");
}

let quizMode = "practice";
window.setQuizMode = function (mode) {
  quizMode = mode === "test" ? "test" : "practice";
  document.getElementById("mode-practice")?.classList.toggle("selected", quizMode === "practice");
  document.getElementById("mode-test")?.classList.toggle("selected", quizMode === "test");
};

document.addEventListener("DOMContentLoaded", () => {
  renderExamSelect().then(async () => {
    const params = new URLSearchParams(window.location.search);
    const linkedExamId = params.get("quiz");
    const select = document.getElementById("examSelect");
    if (linkedExamId && [...select.options].some(option => option.value === linkedExamId)) {
      select.value = linkedExamId;
      await renderHomeExamInfo(linkedExamId);
      document.getElementById("studentName").focus();
    }
    if (params.get("mode") === "test") window.setQuizMode("test");
  });
  document.getElementById("examSelect").addEventListener("change", e => renderHomeExamInfo(e.target.value));
});

window.goHome = function () {
  showView("view-home");
  renderExamSelect();
};

// =====================
// TEACHER LOGIN
// =====================
// thay toàn bộ login/logout/openManager bằng đoạn này
window.showTeacherLogin = function () { showView("view-teacherLogin"); };

window.loginTeacher = async function () {
  const email = document.getElementById("teacherEmail").value.trim();
  const password = document.getElementById("teacherPassword").value;

  if (!email || !password) {
    toast("⚠️ Nhập email và mật khẩu");
    return;
  }

  try {
    await signInWithEmailAndPassword(auth, email, password);
    document.getElementById("teacherPassword").value = "";
    toast("✅ Đăng nhập thành công");
    openManager();
  } catch (e) {
    toast("❌ " + e.message);
  }
};

window.logoutTeacher = async function () {
  await signOut(auth);
  toast("👋 Đã đăng xuất");
  goHome();
};

window.openManager = function () {
  if (!auth.currentUser) {
    showTeacherLogin();
    return;
  }
  showView("view-manager");
  managerTab("exams");
};

// =====================
// QUIZ
// =====================
let quizQuestions = [];
let currentIndex = 0;
let userAnswers = [];
let quizStartTime = null;
let timerInterval = null;
let quizTimeLimitSeconds = 0;
let quizSubmitting = false;

window.startQuiz = async function () {
  const name = document.getElementById("studentName").value.trim();
  const examId = document.getElementById("examSelect").value;
  if (!name) { toast("👤 Nhập tên học sinh trước!"); return; }
  if (!examId) { toast("📋 Chọn đề thi trước!"); return; }

  const snap = await getDocs(collection(db, "exams", examId, "questions"));
  if (snap.empty) { toast("⚠️ Đề này chưa có câu hỏi!"); return; }

  quizQuestions = [];
  snap.forEach(d => quizQuestions.push({ id: d.id, ...d.data() }));
  // shuffle
  quizQuestions.sort(() => Math.random() - 0.5);

  currentIndex = 0;
  userAnswers = new Array(quizQuestions.length).fill(null);

  const examSnap = await getDoc(doc(db, "exams", examId));
  const examData = examSnap.exists() ? examSnap.data() : {};
  document.getElementById("quizExamTitle").textContent = examData.title || "Bài học";
  document.getElementById("quizStudentName").textContent = "👤 " + name;

  quizTimeLimitSeconds = Math.max(0, Number(examData.timeLimitMinutes) || 0) * 60;
  quizSubmitting = false;
  quizStartTime = Date.now();
  startTimer();

  showView("view-quiz");
  renderQuestion();
  renderDots();
};

function startTimer() {
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - quizStartTime) / 1000);
    const remaining = quizTimeLimitSeconds ? Math.max(0, quizTimeLimitSeconds - elapsed) : elapsed;
    const m = String(Math.floor(remaining / 60)).padStart(2, "0");
    const s = String(remaining % 60).padStart(2, "0");
    document.getElementById("timerDisplay").textContent = `${m}:${s}`;
    document.getElementById("quizTimerBadge").classList.toggle("timer-warning", Boolean(quizTimeLimitSeconds && remaining <= 60));
    if (quizTimeLimitSeconds && remaining === 0) {
      clearInterval(timerInterval);
      toast("⏱️ Đã hết giờ — bài làm đang được nộp.");
      window.submitQuiz();
    }
  }, 1000);
}

function renderQuestion() {
  const q = quizQuestions[currentIndex];
  const total = quizQuestions.length;

  document.getElementById("questionCounter").textContent = `Câu ${currentIndex + 1} / ${total}`;
  document.getElementById("questionText").textContent = q.content;
  document.getElementById("quizProgressFill").style.width = `${((currentIndex + 1) / total) * 100}%`;

  const letters = ["A", "B", "C", "D"];
  const answersDiv = document.getElementById("answerOptions");
  answersDiv.innerHTML = "";

  q.options.forEach((opt, i) => {
    const btn = document.createElement("button");
    btn.className = "answer-btn";
    const letter = document.createElement("span");
    letter.className = "ans-letter";
    letter.textContent = letters[i] || String(i + 1);
    const label = document.createElement("span");
    label.textContent = opt;
    btn.append(letter, label);

    const answered = userAnswers[currentIndex] !== null;
    if (answered) {
      btn.disabled = true;
      if (quizMode === "practice") {
        if (i === q.correctAnswer) btn.classList.add("correct");
        else if (i === userAnswers[currentIndex]) btn.classList.add("wrong");
      } else if (i === userAnswers[currentIndex]) {
        btn.classList.add("selected");
      }
    } else {
      btn.onclick = () => selectAnswer(i);
    }
    answersDiv.appendChild(btn);
  });

  document.getElementById("btnPrev").disabled = currentIndex === 0;
  const nextBtn = document.getElementById("btnNext");
  nextBtn.disabled = userAnswers[currentIndex] === null;
  nextBtn.textContent = currentIndex === total - 1 ? "Xem kết quả →" : "Câu sau →";

  const submitBtn = document.getElementById("btnSubmit");
  const allAnswered = userAnswers.every(a => a !== null);
  if (allAnswered) submitBtn.classList.remove("hidden");
  else submitBtn.classList.add("hidden");

  renderDots();
}

function selectAnswer(i) {
  userAnswers[currentIndex] = i;
  const q = quizQuestions[currentIndex];
  const btns = document.querySelectorAll(".answer-btn");
  const letters = ["A", "B", "C", "D"];
  btns.forEach((btn, idx) => {
    btn.disabled = true;
    btn.onclick = null;
    if (quizMode === "practice") {
      if (idx === q.correctAnswer) btn.classList.add("correct");
      else if (idx === i) btn.classList.add("wrong");
    } else if (idx === i) {
      btn.classList.add("selected");
    }
  });
  document.getElementById("btnNext").disabled = false;

  // show submit if all done
  const allAnswered = userAnswers.every(a => a !== null);
  if (allAnswered) document.getElementById("btnSubmit").classList.remove("hidden");
  renderDots();
}

function renderDots() {
  const container = document.getElementById("dotNav");
  container.innerHTML = "";
  quizQuestions.forEach((_, i) => {
    const dot = document.createElement("div");
    dot.className = "dot" + (userAnswers[i] !== null ? " answered" : "") + (i === currentIndex ? " current" : "");
    dot.onclick = () => { currentIndex = i; renderQuestion(); };
    container.appendChild(dot);
  });
}

window.prevQuestion = function () {
  if (currentIndex > 0) { currentIndex--; renderQuestion(); }
};

window.nextQuestion = function () {
  if (currentIndex < quizQuestions.length - 1) {
    currentIndex++;
    renderQuestion();
  } else {
    submitQuiz();
  }
};

window.confirmExit = function () {
  if (confirm("Bạn chắc muốn thoát? Bài làm sẽ không được lưu.")) {
    clearInterval(timerInterval);
    goHome();
  }
};

window.submitQuiz = async function () {
  if (quizSubmitting || !quizQuestions.length) return;
  quizSubmitting = true;
  clearInterval(timerInterval);
  const elapsed = Math.floor((Date.now() - quizStartTime) / 1000);
  const name = document.getElementById("studentName").value.trim();
  const examId = document.getElementById("examSelect").value;

  let score = 0;
  quizQuestions.forEach((q, i) => { if (userAnswers[i] === q.correctAnswer) score++; });
  const total = quizQuestions.length;
  const pct = Math.round((score / total) * 100);

  // save
  try {
    await addDoc(collection(db, "submissions"), {
      examId, fullName: name, score, totalScore: total,
      elapsedSeconds: elapsed, submitTime: serverTimestamp()
    });
  } catch (e) { console.warn("Save failed", e); }

  // result view
  const emoji = pct >= 80 ? "🎉" : pct >= 60 ? "😊" : pct >= 40 ? "😐" : "😢";
  const msg = pct >= 80 ? "Xuất sắc!" : pct >= 60 ? "Khá tốt!" : pct >= 40 ? "Cố lên nhé!" : "Thử lại nào!";
  document.getElementById("resultEmoji").textContent = emoji;
  document.getElementById("resultScore").textContent = `${score}/${total}`;
  document.getElementById("resultMsg").textContent = msg;
  document.getElementById("statCorrect").textContent = score;
  document.getElementById("statWrong").textContent = total - score;
  document.getElementById("statPercent").textContent = pct + "%";
  const m = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const s = String(elapsed % 60).padStart(2, "0");
  document.getElementById("statTime").textContent = `${m}:${s}`;

  // review
  const reviewDiv = document.getElementById("reviewList");
  reviewDiv.innerHTML = quizQuestions.map((q, i) => {
    const correct = userAnswers[i] === q.correctAnswer;
    const userAns = userAnswers[i] !== null ? q.options[userAnswers[i]] : "Chưa trả lời";
    const correctAns = q.options[q.correctAnswer];
    return `
      <div class="review-item">
        <div class="review-item-q">Câu ${i + 1}: ${escapeHtml(q.content)}</div>
        <div class="review-item-ans ${correct ? "correct" : "wrong"}">
          ${correct ? "✅" : "❌"} Bạn chọn: ${escapeHtml(userAns)}
          ${!correct ? ` — Đáp án đúng: ${escapeHtml(correctAns)}` : ""}
        </div>
        ${q.explanation ? `<div class="review-item-explanation">${escapeHtml(q.explanation)}</div>` : ""}
      </div>
    `;
  }).join("");

  showView("view-result");
};

// =====================
// LEADERBOARD
// =====================
window.showLeaderboard = async function () {
  showView("view-leaderboard");
  await renderExamSelect();
  loadLeaderboard();
};

window.loadLeaderboard = async function () {
  const list = document.getElementById("leaderboardList");
  list.innerHTML = `<div class="empty-state">Đang tải...</div>`;
  const filterExam = document.getElementById("lbExamFilter")?.value || "";

  const snap = await getDocs(collection(db, "submissions"));
  let items = [];
  snap.forEach(d => items.push({ id: d.id, ...d.data() }));

  if (filterExam) items = items.filter(i => i.examId === filterExam);
  items.sort((a, b) => (b.score / b.totalScore) - (a.score / a.totalScore) || (a.elapsedSeconds || 9999) - (b.elapsedSeconds || 9999));

  if (items.length === 0) {
    list.innerHTML = `<div class="empty-state">🏆 Chưa có kết quả nào.</div>`; return;
  }

  list.innerHTML = items.map((item, idx) => {
    const pct = Math.round((item.score / item.totalScore) * 100);
    const rankClass = idx === 0 ? "rank-1" : idx === 1 ? "rank-2" : idx === 2 ? "rank-3" : "";
    const rankIcon = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : idx + 1;
    const time = item.elapsedSeconds ? (() => { const m = String(Math.floor(item.elapsedSeconds / 60)).padStart(2,"0"); const s = String(item.elapsedSeconds % 60).padStart(2,"0"); return `⏱ ${m}:${s}`; })() : "";
    const dateStr = item.submitTime ? new Date(item.submitTime.seconds * 1000).toLocaleString("vi-VN") : "";
    return `
      <div class="lb-item">
        <div class="lb-rank ${rankClass}">${rankIcon}</div>
        <div class="lb-info">
          <div class="lb-name">${escapeHtml(item.fullName)}</div>
          <div class="lb-meta">${pct}% ${time ? "· " + time : ""} ${dateStr ? "· " + dateStr : ""}</div>
        </div>
        <div class="lb-score">${item.score}/${item.totalScore}</div>
      </div>
    `;
  }).join("");
};

window.clearLeaderboard = async function () {
  if (!confirm("Xóa toàn bộ bảng điểm?")) return;
  const snap = await getDocs(collection(db, "submissions"));
  for (const d of snap.docs) await deleteDoc(doc(db, "submissions", d.id));
  toast("🗑 Đã xóa bảng điểm!");
  loadLeaderboard();
};

// =====================

window.managerTab = function (tab) {
  ["exams", "create", "submissions"].forEach(t => {
    document.getElementById(`panel-${t}`).classList.toggle("active", t === tab);
    document.getElementById(`panel-${t}`).classList.toggle("hidden", t !== tab);
    document.getElementById(`tab-${t}`).classList.toggle("active", t === tab);
  });
  if (tab === "exams") renderExamList();
  if (tab === "submissions") renderSubmissions();
};

async function renderExamList() {
  const list = document.getElementById("examList");
  list.innerHTML = `<div class="empty-state" style="grid-column:1/-1">Đang tải...</div>`;
  const snap = await getDocs(collection(db, "exams"));
  if (snap.empty) {
    list.innerHTML = `<div class="empty-state" style="grid-column:1/-1">Chưa có đề nào. Hãy tạo đề mới!</div>`; return;
  }
  let html = "";
  for (const docSnap of snap.docs) {
    const d = docSnap.data();
    const qSnap = await getDocs(collection(db, "exams", docSnap.id, "questions"));
    const examId = escapeHtml(docSnap.id);
    const title = escapeHtml(d.title || "Đề chưa đặt tên");
    html += `
      <div class="exam-card">
        <div class="exam-card-title">${title}</div>
        <div class="exam-card-meta">👤 ${escapeHtml(d.creator || "Ẩn danh")}</div>
        ${d.description ? `<div class="exam-card-meta">${escapeHtml(d.description)}</div>` : ""}
        <div class="exam-card-tags">
          <span class="tag">📝 ${qSnap.size} câu</span>
          ${Number(d.timeLimitMinutes) > 0 ? `<span class="tag">⏱ ${Number(d.timeLimitMinutes)} phút</span>` : ""}
        </div>
        <div class="exam-card-actions">
          <button class="btn-primary-sm" onclick="openEditor('${examId}')">✏️ Chỉnh sửa</button>
          <button class="btn-secondary-sm" onclick="shareQuiz('${examId}')">🔗 Chia sẻ</button>
          <button class="btn-danger-sm" onclick="deleteExam('${examId}')">🗑 Xóa</button>
        </div>
      </div>
    `;
  }
  list.innerHTML = html;
}

window.createEmptyExam = async function () {
  const title = document.getElementById("newExamName").value.trim();
  if (!title) { toast("⚠️ Nhập tên đề!"); return; }
  const creator = document.getElementById("creatorName").value.trim();
  const description = document.getElementById("examDescription").value.trim();
  const timeLimitMinutes = Math.max(0, Math.min(240, Number(document.getElementById("newExamTimeLimit").value) || 0));
  const ref = await addDoc(collection(db, "exams"), { title, creator: creator || "Ẩn danh", description, timeLimitMinutes, createdAt: serverTimestamp() });
  clearCreateForm();
  toast("✅ Đã tạo đề!");
  openEditor(ref.id);
};

window.createExamFromBank = async function () {
  const title = document.getElementById("newExamName").value.trim();
  if (!title) { toast("⚠️ Nhập tên đề!"); return; }
  const creator = document.getElementById("creatorName").value.trim();
  const description = document.getElementById("examDescription").value.trim();
  const count = parseInt(document.getElementById("questionCount").value) || 5;
  const timeLimitMinutes = Math.max(0, Math.min(240, Number(document.getElementById("newExamTimeLimit").value) || 0));
  const ref = await addDoc(collection(db, "exams"), { title, creator: creator || "Ẩn danh", description, timeLimitMinutes, createdAt: serverTimestamp() });

  const bank = [
    { content: "Phần mềm nào dùng để lập trình kéo thả cho trẻ em?", options: ["Scratch", "Word", "Excel", "Paint"], correctAnswer: 0 },
    { content: "CPU là viết tắt của từ nào?", options: ["Central Processing Unit", "Computer Personal Unit", "Core Power Unit", "Central Power Usage"], correctAnswer: 0 },
    { content: "RAM dùng để làm gì trong máy tính?", options: ["Lưu trữ vĩnh viễn", "Xử lý đồ họa", "Lưu trữ tạm thời khi chạy chương trình", "Kết nối internet"], correctAnswer: 2 },
    { content: "Phím tắt nào dùng để copy (sao chép)?", options: ["Ctrl+V", "Ctrl+X", "Ctrl+C", "Ctrl+Z"], correctAnswer: 2 },
    { content: "Đuôi file ảnh phổ biến nhất là gì?", options: [".mp3", ".jpg", ".docx", ".exe"], correctAnswer: 1 },
    { content: "Internet và World Wide Web có quan hệ như thế nào?", options: ["Hoàn toàn giống nhau", "Web là một phần của Internet", "Internet là một phần của Web", "Không liên quan"], correctAnswer: 1 },
    { content: "Thiết bị nào là thiết bị đầu vào?", options: ["Màn hình", "Loa", "Máy in", "Bàn phím"], correctAnswer: 3 },
    { content: "1 GB bằng bao nhiêu MB?", options: ["100 MB", "512 MB", "1024 MB", "2048 MB"], correctAnswer: 2 },
    { content: "Hệ điều hành phổ biến nhất trên máy tính là?", options: ["Android", "iOS", "Windows", "Linux"], correctAnswer: 2 },
    { content: "Giao thức nào dùng để truy cập web an toàn?", options: ["FTP", "HTTP", "HTTPS", "SMTP"], correctAnswer: 2 },
  ];
  const selected = [...bank].sort(() => Math.random() - 0.5).slice(0, Math.min(count, bank.length));
  for (const q of selected) await addDoc(collection(db, "exams", ref.id, "questions"), q);
  clearCreateForm();
  toast("✅ Đã tạo đề với câu mẫu!");
  openEditor(ref.id);
};

function clearCreateForm() {
  ["newExamName", "creatorName", "examDescription"].forEach(id => document.getElementById(id).value = "");
  document.getElementById("questionCount").value = "5";
  document.getElementById("newExamTimeLimit").value = "0";
}

window.shareQuiz = async function (examId) {
  const url = new URL("./", window.location.href);
  url.searchParams.set("quiz", examId);
  url.searchParams.set("mode", "practice");
  try {
    await navigator.clipboard.writeText(url.href);
    toast("🔗 Đã sao chép link bài học!");
  } catch {
    window.prompt("Sao chép liên kết bài học này:", url.href);
  }
};

window.deleteExam = async function (examId) {
  if (!confirm("Xóa đề này và toàn bộ câu hỏi?")) return;
  const qSnap = await getDocs(collection(db, "exams", examId, "questions"));
  for (const d of qSnap.docs) await deleteDoc(doc(db, "exams", examId, "questions", d.id));
  await deleteDoc(doc(db, "exams", examId));
  toast("🗑 Đã xóa đề!");
  renderExamList();
};

async function renderSubmissions() {
  const list = document.getElementById("submissionList");
  list.innerHTML = `<div class="empty-state">Đang tải...</div>`;
  const snap = await getDocs(collection(db, "submissions"));
  let items = [];
  snap.forEach(d => items.push({ id: d.id, ...d.data() }));
  items.sort((a, b) => (b.submitTime?.seconds || 0) - (a.submitTime?.seconds || 0));

  if (items.length === 0) {
    list.innerHTML = `<div class="empty-state">📊 Chưa có kết quả nào.</div>`; return;
  }

  // get exam titles
  const examSnaps = {};
  const examIds = [...new Set(items.map(i => i.examId))];
  for (const id of examIds) {
    const s = await getDoc(doc(db, "exams", id));
    examSnaps[id] = s.exists() ? s.data().title : "Đề đã xóa";
  }

  list.innerHTML = items.map(item => {
    const pct = Math.round((item.score / item.totalScore) * 100);
    const scoreClass = pct >= 80 ? "high" : pct >= 50 ? "mid" : "low";
    const dateStr = item.submitTime ? new Date(item.submitTime.seconds * 1000).toLocaleString("vi-VN") : "";
    const timeStr = item.elapsedSeconds ? (() => { const m = String(Math.floor(item.elapsedSeconds / 60)).padStart(2,"0"); const s = String(item.elapsedSeconds % 60).padStart(2,"0"); return `${m}:${s}`; })() : "--";
    return `
      <div class="sub-item">
        <div class="sub-info">
          <div class="sub-name">👤 ${escapeHtml(item.fullName)}</div>
          <div class="sub-meta">📋 ${escapeHtml(examSnaps[item.examId] || item.examId)} · ⏱ ${timeStr} · ${escapeHtml(dateStr)}</div>
        </div>
        <div class="sub-score ${scoreClass}">${item.score}/${item.totalScore} <span style="font-size:14px;color:var(--text-2)">(${pct}%)</span></div>
      </div>
    `;
  }).join("");
}

window.clearAllSubmissions = async function () {
  if (!confirm("Xóa toàn bộ kết quả học sinh?")) return;
  const snap = await getDocs(collection(db, "submissions"));
  for (const d of snap.docs) await deleteDoc(doc(db, "submissions", d.id));
  toast("🗑 Đã xóa tất cả kết quả!");
  renderSubmissions();
};

// =====================
// EDITOR
// =====================
let currentExamId = null;

window.openEditor = async function (examId) {
  currentExamId = examId;
  showView("view-editor");
  const snap = await getDoc(doc(db, "exams", examId));
  if (snap.exists()) {
    const d = snap.data();
    document.getElementById("editorExamTitle").textContent = d.title || "Chỉnh sửa đề";
    document.getElementById("editExamName").value = d.title || "";
    document.getElementById("editCreatorName").value = d.creator || "";
    document.getElementById("editExamDescription").value = d.description || "";
    document.getElementById("editExamTimeLimit").value = Math.max(0, Number(d.timeLimitMinutes) || 0);
  }
  renderQuestionList();
};

async function renderQuestionList() {
  const list = document.getElementById("questionList");
  list.innerHTML = `<div class="empty-state">Đang tải...</div>`;
  const snap = await getDocs(collection(db, "exams", currentExamId, "questions"));
  document.getElementById("editorQuestionCount").textContent = `${snap.size} câu hỏi`;

  if (snap.empty) {
    list.innerHTML = `<div class="empty-state">Chưa có câu hỏi. Thêm câu hỏi bên trái!</div>`; return;
  }

  let idx = 1;
  let html = "";
  snap.forEach(d => {
    const q = d.data();
    const optInputs = q.options.map((opt, i) => `
      <div class="q-ans-item">
        <div class="q-ans-label ${i === q.correctAnswer ? "correct-label" : ""}">
          ${i === q.correctAnswer ? "✅" : ""} Đáp án ${i + 1}
        </div>
        <input id="qo-${d.id}-${i}" class="field-input ans-input" value="${escapeHtml(opt)}">
      </div>
    `).join("");

    const correctOptions = q.options.map((_, i) => `<option value="${i}" ${i === q.correctAnswer ? "selected" : ""}>Đáp án ${i + 1}</option>`).join("");

    html += `
      <div class="q-card">
        <div class="q-card-header">
          <span class="q-num">Câu ${idx}</span>
          <div class="q-card-actions">
            <button class="btn-primary-sm" onclick="saveQuestion('${d.id}', ${q.options.length})">💾 Lưu</button>
            <button class="btn-danger-sm" onclick="deleteQuestion('${d.id}')">🗑</button>
          </div>
        </div>
        <div class="field-group q-content-edit">
          <label class="field-label">Nội dung câu hỏi</label>
          <textarea id="qc-${d.id}" class="field-input field-textarea" rows="2">${escapeHtml(q.content)}</textarea>
        </div>
        <div class="q-answers-grid">${optInputs}</div>
        <div class="q-correct-row">
          <label class="field-label">Đáp án đúng:</label>
          <select id="qa-${d.id}" class="field-input field-select" style="width:auto">
            ${correctOptions}
          </select>
        </div>
      </div>
    `;
    idx++;
  });
  list.innerHTML = html;
}

window.saveExamMeta = async function () {
  const title = document.getElementById("editExamName").value.trim();
  if (!title) { toast("⚠️ Tên đề không được trống!"); return; }
  const creator = document.getElementById("editCreatorName").value.trim();
  const description = document.getElementById("editExamDescription").value.trim();
  const timeLimitMinutes = Math.max(0, Math.min(240, Number(document.getElementById("editExamTimeLimit").value) || 0));
  await updateDoc(doc(db, "exams", currentExamId), { title, creator, description, timeLimitMinutes });
  document.getElementById("editorExamTitle").textContent = title;
  toast("✅ Đã lưu thông tin đề!");
};

// thay saveQuestion cho gọn
window.saveQuestion = async function (qId, optCount) {
  try {
    if (!auth.currentUser) {
      toast("❌ Bạn chưa đăng nhập");
      return;
    }

    const content = document.getElementById(`qc-${qId}`).value.trim();
    const options = [];
    for (let i = 0; i < optCount; i++) {
      options.push(document.getElementById(`qo-${qId}-${i}`).value.trim());
    }
    const correctAnswer = parseInt(document.getElementById(`qa-${qId}`).value);

    await updateDoc(doc(db, "exams", currentExamId, "questions", qId), {
      content,
      options,
      correctAnswer
    });

    toast("✅ Đã lưu");
  } catch (e) {
    console.error(e);
    toast("❌ " + e.message);
  }
};

window.deleteQuestion = async function (qId) {
  if (!confirm("Xóa câu hỏi này?")) return;
  await deleteDoc(doc(db, "exams", currentExamId, "questions", qId));
  toast("🗑 Đã xóa câu hỏi!");
  renderQuestionList();
};

window.addQuestionToCurrentExam = async function () {
  const content = document.getElementById("newQ").value.trim();
  if (!content) { toast("⚠️ Nhập nội dung câu hỏi!"); return; }
  const options = ["a0","a1","a2","a3"].map(id => document.getElementById(id).value.trim());
  if (options.some(o => !o)) { toast("⚠️ Nhập đủ 4 đáp án!"); return; }
  const correctAnswer = parseInt(document.getElementById("newCorrect").value);
  await addDoc(collection(db, "exams", currentExamId, "questions"), { content, options, correctAnswer });
  window.clearQuestionForm();
  toast("✅ Đã thêm câu hỏi!");
  renderQuestionList();
};

window.appendSampleQuestion = async function () {
  await addDoc(collection(db, "exams", currentExamId, "questions"), {
    content: "Câu hỏi mẫu — nhấn 'Lưu' sau khi chỉnh sửa nội dung",
    options: ["Đáp án A", "Đáp án B", "Đáp án C", "Đáp án D"],
    correctAnswer: 0
  });
  toast("✅ Đã thêm câu mẫu!");
  renderQuestionList();
};

window.clearQuestionForm = function () {
  document.getElementById("newQ").value = "";
  ["a0","a1","a2","a3"].forEach(id => document.getElementById(id).value = "");
  document.getElementById("newCorrect").value = "0";
};