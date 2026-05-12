import { db,auth } from "./firebase-config.js";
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
      select.innerHTML += `<option value="${d.id}">${data.title || d.id}</option>`;
    });

    // fill leaderboard filter too
    const lbFilter = document.getElementById("lbExamFilter");
    if (lbFilter) {
      lbFilter.innerHTML = `<option value="">-- Tất cả đề --</option>`;
      snap.forEach(d => {
        lbFilter.innerHTML += `<option value="${d.id}">${d.data().title || d.id}</option>`;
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
  box.innerHTML = `📋 <b>${d.title}</b>${d.creator ? " — " + d.creator : ""}<br>${d.description ? d.description + "<br>" : ""}<span>📝 ${qSnap.size} câu hỏi</span>`;
  box.classList.remove("hidden");
}

document.addEventListener("DOMContentLoaded", () => {
  renderExamSelect();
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
let quizDurationSeconds = 0; // ← THÊM MỚI: tổng thời gian cho phép (giây)

window.startQuiz = async function () {
  const name = document.getElementById("studentName").value.trim();
  const examId = document.getElementById("examSelect").value;
  if (!name) { toast("👤 Nhập tên học sinh trước!"); return; }
  if (!examId) { toast("📋 Chọn đề thi trước!"); return; }

  const snap = await getDocs(collection(db, "exams", examId, "questions"));
  if (snap.empty) { toast("⚠️ Đề này chưa có câu hỏi!"); return; }

  quizQuestions = [];
  snap.forEach(d => quizQuestions.push({ id: d.id, ...d.data() }));
  quizQuestions.sort(() => Math.random() - 0.5);

  currentIndex = 0;
  userAnswers = new Array(quizQuestions.length).fill(null);

  const examSnap = await getDoc(doc(db, "exams", examId));
  const examData = examSnap.exists() ? examSnap.data() : {};
  document.getElementById("quizExamTitle").textContent = examData.title || "Đề thi";
  document.getElementById("quizStudentName").textContent = "👤 " + name;

  // Lấy thời gian từ Firestore (đơn vị phút)
  quizDurationSeconds = examData.duration ? examData.duration * 60 : 0;

  quizStartTime = Date.now();
  startTimer();

  injectAntiCopyStyles();
  enableExamLock();

  showView("view-quiz");
  renderQuestion();
  renderDots();
};

function startTimer() {
  clearInterval(timerInterval);

  if (quizDurationSeconds > 0) {
    // CHẾ ĐỘ ĐẾM NGƯỢC
    timerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - quizStartTime) / 1000);
      const remaining = quizDurationSeconds - elapsed;

      if (remaining <= 0) {
        clearInterval(timerInterval);
        document.getElementById("timerDisplay").textContent = "00:00";
        // Tự động nộp bài
        toast("⏰ Hết giờ! Bài làm đang được nộp...");
        setTimeout(() => submitQuiz(), 1500);
        return;
      }

      const m = String(Math.floor(remaining / 60)).padStart(2, "0");
      const s = String(remaining % 60).padStart(2, "0");
      document.getElementById("timerDisplay").textContent = `${m}:${s}`;

      // Đổi màu đỏ khi còn dưới 60 giây
      const badge = document.getElementById("quizTimerBadge");
      if (remaining <= 60) {
        badge.style.background = "#fee2e2";
        badge.style.color = "#dc2626";
        badge.style.border = "1.5px solid #fca5a5";
      } else if (remaining <= 180) {
        badge.style.background = "#fef9c3";
        badge.style.color = "#b45309";
        badge.style.border = "1.5px solid #fde68a";
      } else {
        badge.style.background = "";
        badge.style.color = "";
        badge.style.border = "";
      }
    }, 1000);

  } else {
    // CHẾ ĐỘ ĐẾM TIẾN (không giới hạn giờ — giữ nguyên như cũ)
    timerInterval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - quizStartTime) / 1000);
      const m = String(Math.floor(elapsed / 60)).padStart(2, "0");
      const s = String(elapsed % 60).padStart(2, "0");
      document.getElementById("timerDisplay").textContent = `${m}:${s}`;
    }, 1000);
  }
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
    btn.innerHTML = `<span class="ans-letter">${letters[i]}</span><span>${opt}</span>`;

    const answered = userAnswers[currentIndex] !== null;
    if (answered) {
      btn.disabled = true;
      if (i === q.correctAnswer) btn.classList.add("correct");
      else if (i === userAnswers[currentIndex]) btn.classList.add("wrong");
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
    if (idx === q.correctAnswer) btn.classList.add("correct");
    else if (idx === i) btn.classList.add("wrong");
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
  const confirmed = confirm(
    "⚠️ BẠN CHẮC CHẮN MUỐN THOÁT?\n\nBài làm sẽ KHÔNG được lưu và bạn sẽ phải làm lại từ đầu."
  );
  if (confirmed) {
    disableExamLock();
    clearInterval(timerInterval);
    tabSwitchCount = 0;
    goHome();
  }
};


window.submitQuiz = async function () {
  disableExamLock();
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
        <div class="review-item-q">Câu ${i + 1}: ${q.content}</div>
        <div class="review-item-ans ${correct ? "correct" : "wrong"}">
          ${correct ? "✅" : "❌"} Bạn chọn: ${userAns}
          ${!correct ? ` — Đáp án đúng: ${correctAns}` : ""}
        </div>
      </div>
    `;
  }).join("");

  showView("view-result");
};

// =====================
// LEADERBOARD NÂNG CAO
// =====================
let leaderboardData = [];    // toàn bộ data từ Firebase
let leaderboardExamTitles = {}; // cache tên đề

window.showLeaderboard = async function () {
  showView("view-leaderboard");

  // Fill dropdown lọc đề
  const lbFilter = document.getElementById("lbExamFilter");
  if (lbFilter) {
    lbFilter.innerHTML = `<option value="">-- Tất cả đề --</option>`;
    const snap = await getDocs(collection(db, "exams"));
    snap.forEach(d => {
      lbFilter.innerHTML += `<option value="${d.id}">${d.data().title || d.id}</option>`;
    });
  }

  loadLeaderboard();
};

window.loadLeaderboard = async function () {
  const list = document.getElementById("leaderboardList");
  list.innerHTML = `<div class="empty-state">Đang tải...</div>`;
  document.getElementById("lbStatsRow").style.display = "none";

  try {
    // Load toàn bộ submissions
    const snap = await getDocs(collection(db, "submissions"));
    let allItems = [];
    snap.forEach(d => allItems.push({ id: d.id, ...d.data() }));

    // Cache tên đề thi cho tất cả examId có trong data
    const examIds = [...new Set(allItems.map(i => i.examId).filter(Boolean))];
    for (const id of examIds) {
      if (!leaderboardExamTitles[id]) {
        const s = await getDoc(doc(db, "exams", id));
        leaderboardExamTitles[id] = s.exists() ? s.data().title : "Đề đã xóa";
      }
    }

    leaderboardData = allItems; // lưu toàn bộ, chưa filter
    applyLeaderboardFilters();

  } catch (e) {
    list.innerHTML = `<div class="empty-state">❌ Lỗi tải dữ liệu</div>`;
    console.error(e);
  }
};

// Hàm trung tâm: áp dụng filter đề + tìm kiếm tên + sắp xếp rồi render
function applyLeaderboardFilters() {
  const filterExam = document.getElementById("lbExamFilter")?.value || "";
  const sortBy     = document.getElementById("lbSortBy")?.value || "score";
  const keyword    = (document.getElementById("lbSearch")?.value || "").toLowerCase().trim();

  let items = [...leaderboardData];

  // 1. Filter theo đề
  if (filterExam) {
    items = items.filter(i => i.examId === filterExam);
  }

  // 2. Filter theo tên
  if (keyword) {
    items = items.filter(i => (i.fullName || "").toLowerCase().includes(keyword));
  }

  // 3. Sắp xếp
  if (sortBy === "score") {
    items.sort((a, b) =>
      (b.score / b.totalScore) - (a.score / a.totalScore) ||
      (a.elapsedSeconds || 9999) - (b.elapsedSeconds || 9999)
    );
  } else if (sortBy === "time") {
    items.sort((a, b) => (a.elapsedSeconds || 9999) - (b.elapsedSeconds || 9999));
  } else if (sortBy === "name") {
    items.sort((a, b) => (a.fullName || "").localeCompare(b.fullName || "", "vi"));
  } else if (sortBy === "date") {
    items.sort((a, b) => (b.submitTime?.seconds || 0) - (a.submitTime?.seconds || 0));
  }

  // 4. Cập nhật thống kê
  renderLeaderboardStats(items);

  // 5. Render danh sách
  renderLeaderboardList(items);
}

// Gọi applyLeaderboardFilters khi thay đổi bất kỳ bộ lọc nào
window.filterLeaderboard = applyLeaderboardFilters;

function renderLeaderboardStats(items) {
  const statsRow = document.getElementById("lbStatsRow");
  if (items.length === 0) { statsRow.style.display = "none"; return; }

  const pcts = items.map(i => Math.round((i.score / i.totalScore) * 100));
  document.getElementById("lbStatTotal").textContent = items.length;
  document.getElementById("lbStatAvg").textContent   = Math.round(pcts.reduce((a,b)=>a+b,0)/pcts.length) + "%";
  document.getElementById("lbStatHigh").textContent  = Math.max(...pcts) + "%";
  document.getElementById("lbStatPass").textContent  = pcts.filter(p => p >= 50).length;
  statsRow.style.display = "grid";
}

function getGrade(pct) {
  if (pct >= 80) return { label: "Xuất sắc", cls: "xuat-sac" };
  if (pct >= 65) return { label: "Khá",      cls: "kha" };
  if (pct >= 50) return { label: "TB",        cls: "trung-binh" };
  return { label: "Yếu", cls: "yeu" };
}

function renderLeaderboardList(items) {
  const list = document.getElementById("leaderboardList");
  if (items.length === 0) {
    list.innerHTML = `<div class="empty-state">🏆 Không có kết quả nào.</div>`; return;
  }

  list.innerHTML = items.map((item, idx) => {
    const pct     = Math.round((item.score / item.totalScore) * 100);
    const grade   = getGrade(pct);
    const rankCls = idx === 0 ? "rank-1" : idx === 1 ? "rank-2" : idx === 2 ? "rank-3" : "";
    const rankIcon = idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉"
      : `<span style="font-size:13px;font-weight:700">${idx + 1}</span>`;
    const timeStr = item.elapsedSeconds
      ? `⏱ ${String(Math.floor(item.elapsedSeconds/60)).padStart(2,"0")}:${String(item.elapsedSeconds%60).padStart(2,"0")}`
      : "";
    const dateStr = item.submitTime
      ? new Date(item.submitTime.seconds * 1000).toLocaleString("vi-VN") : "";

    // Lấy tên đề từ cache — luôn có vì đã load ở loadLeaderboard()
    const examName = leaderboardExamTitles[item.examId] || item.examId || "";

    return `
      <div class="lb-item">
        <div class="lb-rank ${rankCls}">${rankIcon}</div>
        <div class="lb-info" style="flex:1;min-width:0">
          <div class="lb-name">
            ${item.fullName}
            <span class="lb-grade ${grade.cls}">${grade.label}</span>
          </div>
          <div class="lb-meta">
            ${examName ? "📋 " + examName + " · " : ""}${timeStr}${dateStr ? " · " + dateStr : ""}
          </div>
          <div class="lb-bar-wrap">
            <div class="lb-bar-fill" style="width:${pct}%"></div>
          </div>
        </div>
        <div class="lb-score">
          ${item.score}/${item.totalScore}<br>
          <span style="font-size:13px;color:var(--text-2)">${pct}%</span>
        </div>
      </div>
    `;
  }).join("");
}

window.clearLeaderboard = async function () {
  if (!confirm("Xóa toàn bộ bảng điểm?")) return;
  const snap = await getDocs(collection(db, "submissions"));
  for (const d of snap.docs) await deleteDoc(doc(db, "submissions", d.id));
  leaderboardData = [];
  leaderboardExamTitles = {};
  toast("🗑 Đã xóa bảng điểm!");
  loadLeaderboard();
};

// Lọc theo ô tìm kiếm (client-side, không cần gọi lại Firebase)
window.filterLeaderboard = function () {
  const keyword = (document.getElementById("lbSearch")?.value || "").toLowerCase().trim();
  const filtered = keyword
    ? leaderboardData.filter(i => (i.fullName || "").toLowerCase().includes(keyword))
    : leaderboardData;

  // Dùng lại examTitles đã có trong cache — cần truyền lại; đơn giản: render lại không có tên đề
  renderLeaderboardList(filtered, {});
};

window.clearLeaderboard = async function () {
  if (!confirm("Xóa toàn bộ bảng điểm?")) return;
  const snap = await getDocs(collection(db, "submissions"));
  for (const d of snap.docs) await deleteDoc(doc(db, "submissions", d.id));
  leaderboardData = [];
  toast("🗑 Đã xóa bảng điểm!");
  loadLeaderboard();
};

// =====================
// XUẤT EXCEL
// =====================
window.exportLeaderboardExcel = async function () {
  if (leaderboardData.length === 0) {
    toast("⚠️ Không có dữ liệu để xuất!"); return;
  }

  // Lấy tên đề thi
  const examTitles = {};
  const examIds = [...new Set(leaderboardData.map(i => i.examId).filter(Boolean))];
  for (const id of examIds) {
    const s = await getDoc(doc(db, "exams", id));
    examTitles[id] = s.exists() ? s.data().title : "Đề đã xóa";
  }

  // Load SheetJS từ CDN
  if (!window.XLSX) {
    await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");
  }

  const wb = window.XLSX.utils.book_new();

  // ===== SHEET 1: Bảng xếp hạng =====
  const lbRows = [
    ["BẢNG XẾP HẠNG - HKICO QUIZ PRO"],
    ["Xuất ngày: " + new Date().toLocaleString("vi-VN")],
    [],
    ["Hạng", "Họ và tên", "Đề thi", "Điểm", "Tổng câu", "Tỉ lệ %", "Xếp loại", "Thời gian", "Ngày nộp"]
  ];

  leaderboardData.forEach((item, idx) => {
    const pct = Math.round((item.score / item.totalScore) * 100);
    const grade = getGrade(pct).label;
    const timeStr = item.elapsedSeconds
      ? `${String(Math.floor(item.elapsedSeconds/60)).padStart(2,"0")}:${String(item.elapsedSeconds%60).padStart(2,"0")}`
      : "--";
    const dateStr = item.submitTime
      ? new Date(item.submitTime.seconds * 1000).toLocaleString("vi-VN")
      : "";
    lbRows.push([
      idx + 1,
      item.fullName || "",
      examTitles[item.examId] || item.examId || "",
      item.score,
      item.totalScore,
      pct + "%",
      grade,
      timeStr,
      dateStr
    ]);
  });

  // Thêm dòng thống kê cuối
  const pcts = leaderboardData.map(i => Math.round((i.score / i.totalScore) * 100));
  lbRows.push([]);
  lbRows.push(["", "Tổng học sinh:", leaderboardData.length, "", "", "", "", "", ""]);
  lbRows.push(["", "Điểm TB:", "", "", "", Math.round(pcts.reduce((a,b)=>a+b,0)/pcts.length) + "%", "", "", ""]);
  lbRows.push(["", "Cao nhất:", "", "", "", Math.max(...pcts) + "%", "", "", ""]);
  lbRows.push(["", "Thấp nhất:", "", "", "", Math.min(...pcts) + "%", "", "", ""]);
  lbRows.push(["", "Đạt (≥50%):", pcts.filter(p=>p>=50).length + " học sinh", "", "", "", "", "", ""]);

  const ws1 = window.XLSX.utils.aoa_to_sheet(lbRows);

  // Độ rộng cột
  ws1["!cols"] = [
    { wch: 6 }, { wch: 22 }, { wch: 28 }, { wch: 8 },
    { wch: 9 }, { wch: 9 }, { wch: 12 }, { wch: 10 }, { wch: 22 }
  ];

  window.XLSX.utils.book_append_sheet(wb, ws1, "Bảng xếp hạng");

  // ===== SHEET 2: Thống kê theo đề =====
  if (examIds.length > 0) {
    const statRows = [
      ["THỐNG KÊ THEO ĐỀ THI"],
      [],
      ["Tên đề", "Số lượt thi", "Điểm TB", "Cao nhất", "Thấp nhất", "Đạt (≥50%)"]
    ];
    for (const examId of examIds) {
      const group = leaderboardData.filter(i => i.examId === examId);
      const groupPcts = group.map(i => Math.round((i.score / i.totalScore) * 100));
      statRows.push([
        examTitles[examId],
        group.length,
        Math.round(groupPcts.reduce((a,b)=>a+b,0)/groupPcts.length) + "%",
        Math.max(...groupPcts) + "%",
        Math.min(...groupPcts) + "%",
        groupPcts.filter(p=>p>=50).length + "/" + group.length
      ]);
    }
    const ws2 = window.XLSX.utils.aoa_to_sheet(statRows);
    ws2["!cols"] = [{ wch: 30 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
    window.XLSX.utils.book_append_sheet(wb, ws2, "Thống kê theo đề");
  }

  // Tải file
  const filterExam = document.getElementById("lbExamFilter")?.value || "";
  const examSuffix = filterExam && examTitles[filterExam] ? "_" + examTitles[filterExam].replace(/\s+/g, "_") : "";
  const fileName = `BangXepHang${examSuffix}_${formatDateFile()}.xlsx`;
  window.XLSX.writeFile(wb, fileName);
  toast("✅ Đã xuất Excel: " + fileName);
};

// Xuất kết quả sau khi làm bài xong (từ view-result)
window.exportResultExcel = async function () {
  if (!window.XLSX) {
    await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");
  }

  const name = document.getElementById("studentName").value.trim();
  const examId = document.getElementById("examSelect").value;
  const examSnap = await getDoc(doc(db, "exams", examId));
  const examTitle = examSnap.exists() ? examSnap.data().title : "Đề thi";

  const elapsed = Math.floor((Date.now() - quizStartTime) / 1000) || 0;
  const score = parseInt(document.getElementById("statCorrect").textContent) || 0;
  const wrong = parseInt(document.getElementById("statWrong").textContent) || 0;
  const total = score + wrong;
  const pct = Math.round((score / total) * 100);

  const rows = [
    ["KẾT QUẢ BÀI THI - HKICO QUIZ PRO"],
    [],
    ["Họ và tên:", name],
    ["Đề thi:", examTitle],
    ["Ngày thi:", new Date().toLocaleString("vi-VN")],
    [],
    ["", "Số câu", "Tỉ lệ"],
    ["Câu đúng", score, pct + "%"],
    ["Câu sai", wrong, (100 - pct) + "%"],
    ["Tổng cộng", total, ""],
    [],
    ["Thời gian làm bài:", document.getElementById("statTime").textContent],
    ["Xếp loại:", getGrade(pct).label],
  ];

  // Chi tiết từng câu
  rows.push([], ["CHI TIẾT CÂU HỎI"], ["STT", "Câu hỏi", "Đáp án bạn chọn", "Đáp án đúng", "Kết quả"]);
  quizQuestions.forEach((q, i) => {
    const userAns = userAnswers[i] !== null ? q.options[userAnswers[i]] : "Chưa trả lời";
    const correctAns = q.options[q.correctAnswer];
    const ok = userAnswers[i] === q.correctAnswer ? "✔ Đúng" : "✘ Sai";
    rows.push([i + 1, q.content, userAns, correctAns, ok]);
  });

  const wb = window.XLSX.utils.book_new();
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 6 }, { wch: 45 }, { wch: 25 }, { wch: 25 }, { wch: 10 }];
  window.XLSX.utils.book_append_sheet(wb, ws, "Kết quả");

  const fileName = `KetQua_${name.replace(/\s+/g,"_")}_${formatDateFile()}.xlsx`;
  window.XLSX.writeFile(wb, fileName);
  toast("✅ Đã xuất Excel kết quả!");
};

// =====================
// UTILS XUẤT FILE
// =====================
function formatDateFile() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,"0")}${String(d.getDate()).padStart(2,"0")}`;
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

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
    html += `
      <div class="exam-card">
        <div class="exam-card-title">${d.title || "Đề chưa đặt tên"}</div>
        <div class="exam-card-meta">👤 ${d.creator || "Ẩn danh"}</div>
        ${d.description ? `<div class="exam-card-meta">${d.description}</div>` : ""}
        <div class="exam-card-tags">
          <span class="tag">📝 ${qSnap.size} câu</span>
        </div>
        <div class="exam-card-actions">
          <button class="btn-primary-sm" onclick="openEditor('${docSnap.id}')">✏️ Chỉnh sửa</button>
          <button class="btn-danger-sm" onclick="deleteExam('${docSnap.id}')">🗑 Xóa</button>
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
  const duration = parseInt(document.getElementById("examDuration").value) || 0; // ← THÊM
  const ref = await addDoc(collection(db, "exams"), {
    title, creator: creator || "Ẩn danh", description,
    duration,          // ← THÊM
    createdAt: serverTimestamp()
  });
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
  const ref = await addDoc(collection(db, "exams"), { title, creator: creator || "Ẩn danh", description, createdAt: serverTimestamp() });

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
}

window.deleteExam = async function (examId) {
  if (!confirm("Xóa đề này và toàn bộ câu hỏi?")) return;
  const qSnap = await getDocs(collection(db, "exams", examId, "questions"));
  for (const d of qSnap.docs) await deleteDoc(doc(db, "exams", examId, "questions", d.id));
  await deleteDoc(doc(db, "exams", examId));
  toast("🗑 Đã xóa đề!");
  renderExamList();
};

// =====================
// TEACHER SUBMISSIONS (nâng cấp)
// =====================
let submissionData = [];
let submissionExamTitles = {};

async function renderSubmissions() {
  // Reset
  document.getElementById("teacherStatsRow").style.display = "none";
  document.getElementById("submissionList").innerHTML = "";
  document.getElementById("subEmpty").style.display = "none";
  document.getElementById("submissionTable").style.display = "table";

  // Điền dropdown lọc đề
  const subFilter = document.getElementById("subExamFilter");
  subFilter.innerHTML = `<option value="">-- Tất cả đề --</option>`;

  try {
    const examSnap = await getDocs(collection(db, "exams"));
    examSnap.forEach(d => {
      submissionExamTitles[d.id] = d.data().title || d.id;
      subFilter.innerHTML += `<option value="${d.id}">${d.data().title || d.id}</option>`;
    });

    const snap = await getDocs(collection(db, "submissions"));
    submissionData = [];
    snap.forEach(d => submissionData.push({ id: d.id, ...d.data() }));

    applySubmissionFilters();
  } catch (e) {
    document.getElementById("submissionList").innerHTML =
      `<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--danger)">❌ Lỗi tải dữ liệu</td></tr>`;
    console.error(e);
  }
}

window.applySubmissionFilters = function () {
  const filterExam = document.getElementById("subExamFilter")?.value || "";
  const sortBy     = document.getElementById("subSortBy")?.value || "date";
  const keyword    = (document.getElementById("subSearch")?.value || "").toLowerCase().trim();

  let items = [...submissionData];

  if (filterExam) items = items.filter(i => i.examId === filterExam);
  if (keyword)    items = items.filter(i => (i.fullName || "").toLowerCase().includes(keyword));

  if (sortBy === "score") {
    items.sort((a, b) => (b.score / b.totalScore) - (a.score / a.totalScore));
  } else if (sortBy === "time") {
    items.sort((a, b) => (a.elapsedSeconds || 9999) - (b.elapsedSeconds || 9999));
  } else if (sortBy === "name") {
    items.sort((a, b) => (a.fullName || "").localeCompare(b.fullName || "", "vi"));
  } else {
    items.sort((a, b) => (b.submitTime?.seconds || 0) - (a.submitTime?.seconds || 0));
  }

  renderTeacherStats(items);
  renderSubmissionTable(items);
};

function renderTeacherStats(items) {
  const statsRow = document.getElementById("teacherStatsRow");
  if (items.length === 0) { statsRow.style.display = "none"; return; }
  const pcts = items.map(i => Math.round((i.score / i.totalScore) * 100));
  document.getElementById("tscTotal").textContent = items.length;
  document.getElementById("tscPass").textContent  = pcts.filter(p => p >= 50).length;
  document.getElementById("tscAvg").textContent   = Math.round(pcts.reduce((a,b)=>a+b,0)/pcts.length) + "%";
  document.getElementById("tscHigh").textContent  = Math.max(...pcts) + "%";
  statsRow.style.display = "grid";
}

function renderSubmissionTable(items) {
  const tbody = document.getElementById("submissionList");
  const empty = document.getElementById("subEmpty");
  const table = document.getElementById("submissionTable");

  if (items.length === 0) {
    table.style.display = "none";
    empty.style.display = "block";
    return;
  }
  table.style.display = "table";
  empty.style.display = "none";

  tbody.innerHTML = items.map((item, idx) => {
    const pct      = Math.round((item.score / item.totalScore) * 100);
    const grade    = getGrade(pct);
    const timeStr  = item.elapsedSeconds
      ? `${String(Math.floor(item.elapsedSeconds/60)).padStart(2,"0")}:${String(item.elapsedSeconds%60).padStart(2,"0")}`
      : "--";
    const dateStr  = item.submitTime
      ? new Date(item.submitTime.seconds * 1000).toLocaleString("vi-VN") : "--";
    const examTitle = submissionExamTitles[item.examId] || "Đề đã xóa";
    const examCode  = item.examId ? item.examId.slice(0, 8).toUpperCase() : "--";
    const pctBar   = `<div class="sub-pct-wrap"><div class="sub-pct-fill ${grade.cls}" style="width:${pct}%"></div></div>`;
    const rowCls   = pct >= 80 ? "row-high" : pct >= 50 ? "row-mid" : "row-low";

    return `
      <tr class="${rowCls}">
        <td class="col-rank">${idx + 1}</td>
        <td class="col-name">
          <span class="sub-avatar">${(item.fullName || "?")[0].toUpperCase()}</span>
          ${item.fullName || "Ẩn danh"}
        </td>
        <td class="col-exam">${examTitle}</td>
        <td class="col-code"><span class="exam-code-badge">${examCode}</span></td>
        <td class="col-score">${item.score}<span class="score-total">/${item.totalScore}</span></td>
        <td class="col-pct">${pctBar}<span class="pct-text">${pct}%</span></td>
        <td class="col-grade"><span class="grade-badge ${grade.cls}">${grade.label}</span></td>
        <td class="col-time">⏱ ${timeStr}</td>
        <td class="col-date">${dateStr}</td>
      </tr>
    `;
  }).join("");
}

window.exportSubmissionsExcel = async function () {
  if (submissionData.length === 0) { toast("⚠️ Không có dữ liệu để xuất!"); return; }
  if (!window.XLSX) await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");

  const rows = [
    ["KẾT QUẢ HỌC SINH - HKICO QUIZ PRO"],
    ["Xuất ngày: " + new Date().toLocaleString("vi-VN")],
    [],
    ["#", "Họ và tên", "Tên đề thi", "Mã đề", "Điểm", "Tổng câu", "Tỉ lệ %", "Xếp loại", "Thời gian", "Ngày nộp"]
  ];

  const filterExam = document.getElementById("subExamFilter")?.value || "";
  let items = filterExam ? submissionData.filter(i => i.examId === filterExam) : [...submissionData];
  items.sort((a, b) => (b.submitTime?.seconds||0) - (a.submitTime?.seconds||0));

  items.forEach((item, idx) => {
    const pct   = Math.round((item.score / item.totalScore) * 100);
    const grade = getGrade(pct).label;
    const timeStr = item.elapsedSeconds
      ? `${String(Math.floor(item.elapsedSeconds/60)).padStart(2,"0")}:${String(item.elapsedSeconds%60).padStart(2,"0")}` : "--";
    const dateStr = item.submitTime ? new Date(item.submitTime.seconds*1000).toLocaleString("vi-VN") : "";
    rows.push([
      idx+1, item.fullName||"", submissionExamTitles[item.examId]||"Đề đã xóa",
      (item.examId||"").slice(0,8).toUpperCase(),
      item.score, item.totalScore, pct+"%", grade, timeStr, dateStr
    ]);
  });

  const wb = window.XLSX.utils.book_new();
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{wch:5},{wch:22},{wch:28},{wch:10},{wch:7},{wch:9},{wch:9},{wch:12},{wch:10},{wch:22}];
  window.XLSX.utils.book_append_sheet(wb, ws, "Kết quả học sinh");
  window.XLSX.writeFile(wb, `KetQuaHocSinh_${formatDateFile()}.xlsx`);
  toast("✅ Đã xuất Excel!");
};


window.exportSubmissionsExcel = async function () {
  if (submissionData.length === 0) { toast("⚠️ Không có dữ liệu để xuất!"); return; }
  if (!window.XLSX) await loadScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");

  const rows = [
    ["KẾT QUẢ HỌC SINH - HKICO QUIZ PRO"],
    ["Xuất ngày: " + new Date().toLocaleString("vi-VN")],
    [],
    ["#", "Họ và tên", "Tên đề thi", "Mã đề", "Điểm", "Tổng câu", "Tỉ lệ %", "Xếp loại", "Thời gian", "Ngày nộp"]
  ];

  const filterExam = document.getElementById("subExamFilter")?.value || "";
  let items = filterExam ? submissionData.filter(i => i.examId === filterExam) : [...submissionData];
  items.sort((a, b) => (b.submitTime?.seconds||0) - (a.submitTime?.seconds||0));

  items.forEach((item, idx) => {
    const pct   = Math.round((item.score / item.totalScore) * 100);
    const grade = getGrade(pct).label;
    const timeStr = item.elapsedSeconds
      ? `${String(Math.floor(item.elapsedSeconds/60)).padStart(2,"0")}:${String(item.elapsedSeconds%60).padStart(2,"0")}` : "--";
    const dateStr = item.submitTime ? new Date(item.submitTime.seconds*1000).toLocaleString("vi-VN") : "";
    rows.push([
      idx+1, item.fullName||"", submissionExamTitles[item.examId]||"Đề đã xóa",
      (item.examId||"").slice(0,8).toUpperCase(),
      item.score, item.totalScore, pct+"%", grade, timeStr, dateStr
    ]);
  });

  const wb = window.XLSX.utils.book_new();
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{wch:5},{wch:22},{wch:28},{wch:10},{wch:7},{wch:9},{wch:9},{wch:12},{wch:10},{wch:22}];
  window.XLSX.utils.book_append_sheet(wb, ws, "Kết quả học sinh");
  window.XLSX.writeFile(wb, `KetQuaHocSinh_${formatDateFile()}.xlsx`);
  toast("✅ Đã xuất Excel!");
};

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
    document.getElementById("editExamDuration").value = d.duration || ""; // ← THÊM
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
        <input id="qo-${d.id}-${i}" class="field-input ans-input" value="${opt}">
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
          <textarea id="qc-${d.id}" class="field-input field-textarea" rows="2">${q.content}</textarea>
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
  const duration = parseInt(document.getElementById("editExamDuration").value) || 0; // ← THÊM
  await updateDoc(doc(db, "exams", currentExamId), { title, creator, description, duration }); // ← THÊM duration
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

// =====================
// LOCK SCREEN KHI LÀM BÀI
// =====================

let examLocked = false;

function enableExamLock() {
  examLocked = true;

  // 1. Chặn copy (Ctrl+C, Ctrl+A, Ctrl+X)
  document.addEventListener("keydown", blockExamKeys);
  document.addEventListener("copy", blockCopy);
  document.addEventListener("cut", blockCopy);
  
  // 2. Chặn chuột phải
  document.addEventListener("contextmenu", blockContextMenu);
  
  // 3. Chặn chọn văn bản
  document.addEventListener("selectstart", blockSelect);

  // 4. Cảnh báo khi đóng tab / tải lại trang
  window.addEventListener("beforeunload", beforeUnloadHandler);

  // 5. Cảnh báo khi chuyển tab (visibility change)
  document.addEventListener("visibilitychange", visibilityHandler);
}

function disableExamLock() {
  examLocked = false;
  document.removeEventListener("keydown", blockExamKeys);
  document.removeEventListener("copy", blockCopy);
  document.removeEventListener("cut", blockCopy);
  document.removeEventListener("contextmenu", blockContextMenu);
  document.removeEventListener("selectstart", blockSelect);
  window.removeEventListener("beforeunload", beforeUnloadHandler);
  document.removeEventListener("visibilitychange", visibilityHandler);
}

function blockExamKeys(e) {
  if (!examLocked) return;
  const blocked = [
    e.ctrlKey && e.key === "c",   // Copy
    e.ctrlKey && e.key === "a",   // Select all
    e.ctrlKey && e.key === "x",   // Cut
    e.ctrlKey && e.key === "v",   // Paste
    e.ctrlKey && e.key === "u",   // View source
    e.ctrlKey && e.key === "s",   // Save
    e.ctrlKey && e.key === "p",   // Print
    e.ctrlKey && e.shiftKey && e.key === "I", // DevTools
    e.ctrlKey && e.shiftKey && e.key === "J", // Console
    e.ctrlKey && e.shiftKey && e.key === "C", // Inspector
    e.key === "F12",              // DevTools
    e.key === "PrintScreen",      // Screenshot (cảnh báo)
  ];

  if (blocked.some(Boolean)) {
    e.preventDefault();
    e.stopPropagation();
    toast("⚠️ Không được phép trong lúc làm bài!");
    return false;
  }
}

function blockCopy(e) {
  if (!examLocked) return;
  e.preventDefault();
  toast("⚠️ Không được sao chép trong lúc làm bài!");
}

function blockContextMenu(e) {
  if (!examLocked) return;
  e.preventDefault();
  toast("⚠️ Không được dùng chuột phải trong lúc làm bài!");
}

function blockSelect(e) {
  if (!examLocked) return;
  e.preventDefault();
}

function beforeUnloadHandler(e) {
  if (!examLocked) return;
  e.preventDefault();
  e.returnValue = "Bạn đang làm bài! Thoát ra sẽ mất toàn bộ bài làm.";
  return e.returnValue;
}

let tabSwitchCount = 0;
function visibilityHandler() {
  if (!examLocked) return;
  if (document.hidden) {
    tabSwitchCount++;
    // Khi quay lại tab
    document.addEventListener("visibilitychange", function onReturn() {
      if (!document.hidden) {
        toast(`⚠️ Cảnh báo: Bạn đã rời khỏi màn hình thi! (lần ${tabSwitchCount})`);
        document.removeEventListener("visibilitychange", onReturn);
      }
    });
  }
}

// CSS chặn user-select — thêm vào <style> hoặc inject qua JS
function injectAntiCopyStyles() {
  if (document.getElementById("anti-copy-style")) return;
  const style = document.createElement("style");
  style.id = "anti-copy-style";
  style.textContent = `
    #view-quiz, #view-quiz * {
      -webkit-user-select: none !important;
      -moz-user-select: none !important;
      -ms-user-select: none !important;
      user-select: none !important;
    }
  `;
  document.head.appendChild(style);
}
function hideAllViews() {
  document.querySelectorAll(".view").forEach(view => {
    view.classList.add("hidden");
    view.classList.remove("active");
  });
}

function showTeacherLogin() {
  hideAllViews();

  const view = document.getElementById("view-teacherLogin");

  view.classList.remove("hidden");
  view.classList.add("active");
}

window.showTeacherLogin = showTeacherLogin;