import { db, auth } from "./firebase-config.js";
import {
  collection, addDoc, getDocs, doc, getDoc,
  updateDoc, deleteDoc, serverTimestamp, query, orderBy,
  setDoc, onSnapshot, runTransaction
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

// =====================
// UTILS
// =====================
import { signInAnonymously, signInWithEmailAndPassword, signOut }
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
    const roomCode = params.get("room");
    if (roomCode) {
      document.getElementById("roomCodeInput").value = roomCode.replace(/\D/g, "").slice(0, 6);
      document.getElementById("studentName").focus();
    }
  });
  document.getElementById("examSelect").addEventListener("change", e => renderHomeExamInfo(e.target.value));
});

window.goHome = function () {
  if (studentRoom) {
    clearRoomSubscriptions();
    studentRoom = null;
  }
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
let studentRoom = null;
let activeTeacherRoom = null;
let activeTeacherQuestions = [];
let activeTeacherParticipants = [];
let activeTeacherResponses = [];
let roomUnsubscribers = [];

function clearRoomSubscriptions() {
  roomUnsubscribers.forEach(unsubscribe => unsubscribe());
  roomUnsubscribers = [];
}

function listenToStudentRoom(code) {
  clearRoomSubscriptions();
  const roomRef = doc(db, "rooms", code);
  roomUnsubscribers.push(onSnapshot(roomRef, snapshot => {
    if (!snapshot.exists()) {
      toast("Phòng học đã bị đóng.");
      window.leaveLiveRoom();
      return;
    }
    studentRoom = { code, ...snapshot.data() };
    if (studentRoom.status === "active" && document.getElementById("view-waiting").classList.contains("active")) {
      window.startQuiz();
    } else if (studentRoom.status === "active" && document.getElementById("view-quiz").classList.contains("active")) {
      const nextIndex = Math.min(studentRoom.currentIndex || 0, quizQuestions.length - 1);
      if (nextIndex !== currentIndex) {
        currentIndex = nextIndex;
        renderQuestion();
      }
    } else if (studentRoom.status === "ended" && document.getElementById("view-quiz").classList.contains("active")) {
      window.submitQuiz();
    } else if (studentRoom.status === "lobby" && document.getElementById("view-waiting").classList.contains("active")) {
      document.getElementById("waitingRoomStatus").textContent = "Đang chờ giáo viên bắt đầu...";
    }
  }, error => toast("Không thể đồng bộ phòng: " + error.message)));
}

window.joinLiveRoom = async function () {
  const code = document.getElementById("roomCodeInput").value.replace(/\D/g, "").slice(0, 6);
  const name = document.getElementById("studentName").value.trim();
  if (!/^\d{6}$/.test(code)) return toast("Nhập mã phòng gồm 6 chữ số.");
  if (!name) return toast("Nhập tên của bạn trước khi vào phòng.");

  try {
    if (!auth.currentUser) await signInAnonymously(auth);
    const roomSnapshot = await getDoc(doc(db, "rooms", code));
    if (!roomSnapshot.exists()) return toast("Không tìm thấy phòng. Kiểm tra lại mã nhé.");
    const room = roomSnapshot.data();
    if (room.status === "ended") return toast("Phòng này đã kết thúc.");
    const examSnapshot = await getDoc(doc(db, "exams", room.examId));
    if (!examSnapshot.exists()) return toast("Bài học của phòng này không còn khả dụng.");

    studentRoom = { code, ...room };
    document.getElementById("examSelect").value = room.examId;
    const participantRef = doc(db, "rooms", code, "participants", auth.currentUser.uid);
    const existingParticipant = await getDoc(participantRef);
    const previousParticipant = existingParticipant.exists() ? existingParticipant.data() : {};
    await setDoc(participantRef, {
      uid: auth.currentUser.uid,
      name: name.slice(0, 80),
      score: previousParticipant.score || 0,
      correct: previousParticipant.correct || 0,
      answeredCount: previousParticipant.answeredCount || 0,
      completed: Boolean(previousParticipant.completed),
      joinedAt: previousParticipant.joinedAt || serverTimestamp()
    });
    listenToStudentRoom(code);
    if (room.status === "active") {
      await window.startQuiz();
    } else {
      document.getElementById("waitingRoomTitle").textContent = room.examTitle || "Đã vào phòng";
      document.getElementById("waitingRoomStatus").textContent = "Đang chờ giáo viên bắt đầu...";
      document.getElementById("waitingRoomCode").textContent = code;
      showView("view-waiting");
    }
  } catch (error) {
    toast("Không thể vào phòng: " + error.message);
  }
};

window.leaveLiveRoom = function () {
  clearRoomSubscriptions();
  studentRoom = null;
  showView("view-home");
};

window.leaveTeacherRoom = function () {
  clearRoomSubscriptions();
  activeTeacherRoom = null;
  activeTeacherQuestions = [];
  managerTab("live");
};

window.startQuiz = async function () {
  const name = document.getElementById("studentName").value.trim();
  const examId = document.getElementById("examSelect").value;
  if (!name) { toast("👤 Nhập tên học sinh trước!"); return; }
  if (!examId) { toast("📋 Chọn đề thi trước!"); return; }

  const snap = await getDocs(collection(db, "exams", examId, "questions"));
  if (snap.empty) { toast("⚠️ Đề này chưa có câu hỏi!"); return; }

  const fetchedQuestions = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  if (studentRoom?.examId === examId && Array.isArray(studentRoom.questionIds)) {
    const questionMap = new Map(fetchedQuestions.map(question => [question.id, question]));
    quizQuestions = studentRoom.questionIds.map(id => questionMap.get(id)).filter(Boolean);
  } else {
    quizQuestions = fetchedQuestions.sort(() => Math.random() - 0.5);
  }
  if (!quizQuestions.length) { toast("⚠️ Phòng chưa có câu hỏi khả dụng."); return; }

  currentIndex = 0;
  if (studentRoom?.status === "active") {
    currentIndex = Math.min(studentRoom.currentIndex || 0, quizQuestions.length - 1);
    quizMode = "practice";
  }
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
  if (!q) return;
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
  document.getElementById("btnPrev").classList.toggle("hidden", Boolean(studentRoom));
  const nextBtn = document.getElementById("btnNext");
  nextBtn.disabled = studentRoom?.status === "active" || userAnswers[currentIndex] === null;
  nextBtn.classList.toggle("hidden", Boolean(studentRoom));
  document.getElementById("dotNav").classList.toggle("hidden", Boolean(studentRoom));
  nextBtn.textContent = currentIndex === total - 1 ? "Xem kết quả →" : "Câu sau →";

  const submitBtn = document.getElementById("btnSubmit");
  const allAnswered = userAnswers.every(a => a !== null);
  if (allAnswered && !studentRoom) submitBtn.classList.remove("hidden");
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
  document.getElementById("btnNext").disabled = Boolean(studentRoom);
  if (studentRoom && auth.currentUser) recordLiveAnswer(q, i).catch(error => toast("Không lưu được câu trả lời: " + error.message));

  // show submit if all done
  const allAnswered = userAnswers.every(a => a !== null);
  if (allAnswered && !studentRoom) document.getElementById("btnSubmit").classList.remove("hidden");
  renderDots();
}

async function recordLiveAnswer(question, selectedIndex) {
  if (!studentRoom || !auth.currentUser) return;
  const uid = auth.currentUser.uid;
  const isCorrect = selectedIndex === question.correctAnswer;
  const correct = userAnswers.reduce((count, answer, index) => count + (answer === quizQuestions[index]?.correctAnswer ? 1 : 0), 0);
  const answerRef = doc(db, "rooms", studentRoom.code, "responses", `${uid}_${question.id}`);
  const participantRef = doc(db, "rooms", studentRoom.code, "participants", uid);
  await Promise.all([
    setDoc(answerRef, {
      uid,
      questionId: question.id,
      questionIndex: currentIndex,
      selectedIndex,
      isCorrect,
      answeredAt: serverTimestamp()
    }),
    updateDoc(participantRef, {
      score: correct,
      correct,
      answeredCount: userAnswers.filter(answer => answer !== null).length
    })
  ]);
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
      elapsedSeconds: elapsed, mode: quizMode, submitTime: serverTimestamp()
    });
  } catch (e) { console.warn("Save failed", e); }
  if (studentRoom && auth.currentUser) {
    try {
      await updateDoc(doc(db, "rooms", studentRoom.code, "participants", auth.currentUser.uid), {
        score,
        correct: score,
        answeredCount: userAnswers.filter(answer => answer !== null).length,
        completed: true
      });
    } catch (e) {
      toast("Bài đã nộp nhưng không thể cập nhật bảng phòng: " + e.message);
    }
  }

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
  ["exams", "create", "live", "submissions"].forEach(t => {
    document.getElementById(`panel-${t}`).classList.toggle("active", t === tab);
    document.getElementById(`panel-${t}`).classList.toggle("hidden", t !== tab);
    document.getElementById(`tab-${t}`).classList.toggle("active", t === tab);
  });
  if (tab === "exams") renderExamList();
  if (tab === "live") renderLiveRoom();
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
          <button class="btn-primary-sm" onclick="startLiveGame('${examId}')">🎮 Tổ chức</button>
          <button class="btn-secondary-sm" onclick="shareQuiz('${examId}')">🔗 Chia sẻ</button>
          <button class="btn-danger-sm" onclick="deleteExam('${examId}')">🗑 Xóa</button>
        </div>
      </div>
    `;
  }
  list.innerHTML = html;
}

window.startLiveGame = async function (examId) {
  if (!auth.currentUser) return toast("Đăng nhập lại tài khoản giáo viên trước khi mở phòng.");
  try {
    const questionSnapshot = await getDocs(collection(db, "exams", examId, "questions"));
    if (questionSnapshot.empty) return toast("Thêm ít nhất một câu hỏi trước khi tổ chức.");
    if (questionSnapshot.size > 200) return toast("Một phòng trực tiếp hỗ trợ tối đa 200 câu hỏi.");
    const examSnapshot = await getDoc(doc(db, "exams", examId));
    if (!examSnapshot.exists()) return toast("Không tìm thấy bài học này.");
    const questionDocs = questionSnapshot.docs;
    let code = "";
    let room = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const random = new Uint32Array(1);
      crypto.getRandomValues(random);
      code = String(100000 + (random[0] % 900000));
      const roomRef = doc(db, "rooms", code);
      const created = await runTransaction(db, async transaction => {
        if ((await transaction.get(roomRef)).exists()) return false;
        room = {
          code,
          hostUid: auth.currentUser.uid,
          examId,
          examTitle: examSnapshot.data().title || "Bài học",
          questionIds: questionDocs.map(question => question.id),
          currentIndex: 0,
          status: "lobby",
          createdAt: serverTimestamp()
        };
        transaction.set(roomRef, room);
        return true;
      });
      if (created) break;
      code = "";
    }
    if (!code || !room) throw new Error("Không tạo được mã phòng duy nhất. Hãy thử lại.");
    clearRoomSubscriptions();
    activeTeacherRoom = { ...room, createdAt: Date.now() };
    activeTeacherQuestions = questionDocs.map(question => ({ id: question.id, ...question.data() }));
    activeTeacherParticipants = [];
    activeTeacherResponses = [];
    roomUnsubscribers.push(onSnapshot(doc(db, "rooms", code), snapshot => {
      if (snapshot.exists()) {
        activeTeacherRoom = { code, ...snapshot.data() };
        renderLiveRoom();
      }
    }, error => toast("Lỗi đồng bộ phòng: " + error.message)));
    roomUnsubscribers.push(onSnapshot(collection(db, "rooms", code, "participants"), snapshot => {
      activeTeacherParticipants = snapshot.docs.map(participant => ({ uid: participant.id, ...participant.data() }));
      renderLiveRoom();
    }, error => toast("Lỗi tải danh sách học sinh: " + error.message)));
    roomUnsubscribers.push(onSnapshot(collection(db, "rooms", code, "responses"), snapshot => {
      activeTeacherResponses = snapshot.docs.map(response => response.data());
      renderLiveRoom();
    }, error => toast("Lỗi tải câu trả lời: " + error.message)));
    managerTab("live");
  } catch (error) {
    toast("Không thể tạo phòng trực tiếp: " + error.message);
  }
};

function renderLiveRoom() {
  const panel = document.getElementById("liveRoomPanel");
  if (!panel) return;
  const room = activeTeacherRoom;
  if (!room) {
    panel.innerHTML = `<div class="empty-state">Chọn một bài học trong thư viện và nhấn “Tổ chức” để mở phòng.</div>`;
    return;
  }
  const joinUrl = new URL("./", window.location.href);
  joinUrl.searchParams.set("room", room.code);
  const question = activeTeacherQuestions[room.currentIndex];
  const answered = activeTeacherResponses.filter(response => response.questionIndex === room.currentIndex).length;
  const statusLabel = { lobby: "Đang chờ", active: "Đang diễn ra", ended: "Đã kết thúc" }[room.status] || room.status;
  panel.innerHTML = `
    <div class="live-room-card">
      <div class="panel-header">
        <div><h3>${escapeHtml(room.examTitle)}</h3><div class="exam-card-meta">${statusLabel} · ${activeTeacherQuestions.length} câu hỏi</div></div>
      </div>
      <div class="live-room-code">${escapeHtml(room.code)}</div>
      <p class="exam-card-meta">Học sinh nhập mã phòng hoặc mở link: <a href="${escapeHtml(joinUrl.href)}">${escapeHtml(joinUrl.href)}</a></p>
      <div class="live-room-actions">
        <button class="btn-secondary-sm" onclick="copyLiveRoomLink()">🔗 Sao chép link</button>
        ${room.status === "lobby" ? `<button class="btn-primary-sm" onclick="liveRoomAction('start')">▶ Bắt đầu</button>` : ""}
        ${room.status === "active" ? `<button class="btn-secondary-sm" onclick="liveRoomAction('previous')" ${room.currentIndex <= 0 ? "disabled" : ""}>← Câu trước</button><button class="btn-primary-sm" onclick="liveRoomAction('next')">Câu tiếp →</button>` : ""}
        ${room.status !== "ended" ? `<button class="btn-danger-sm" onclick="liveRoomAction('end')">Kết thúc phiên</button>` : ""}
      </div>
      ${question ? `<div class="live-question-preview">Câu ${room.currentIndex + 1}/${activeTeacherQuestions.length}: ${escapeHtml(question.content)}<div class="exam-card-meta">${answered} lượt trả lời ở câu này</div></div>` : ""}
      <h3>Học sinh trong phòng (${activeTeacherParticipants.length})</h3>
      <div class="live-participants">
        ${activeTeacherParticipants.map(participant => {
          const answers = activeTeacherResponses.filter(response => response.uid === participant.uid);
          const correctCount = answers.filter(response => response.isCorrect).length;
          return `<div class="live-participant"><b>${escapeHtml(participant.name)}</b><div class="exam-card-meta">${correctCount} đúng · ${answers.length}/${activeTeacherQuestions.length} đã trả lời${participant.completed ? " · Hoàn thành" : ""}</div></div>`;
        }).join("") || `<p class="exam-card-meta">Chưa có học sinh tham gia.</p>`}
      </div>
    </div>`;
};

window.liveRoomAction = async function (action) {
  if (!activeTeacherRoom || !auth.currentUser || activeTeacherRoom.hostUid !== auth.currentUser.uid) {
    return toast("Chỉ giáo viên tạo phòng mới có thể điều khiển phiên này.");
  }
  const roomRef = doc(db, "rooms", activeTeacherRoom.code);
  try {
    if (action === "start") {
      await updateDoc(roomRef, { status: "active", currentIndex: 0 });
    } else if (action === "next") {
      const next = activeTeacherRoom.currentIndex + 1;
      await updateDoc(roomRef, next >= activeTeacherQuestions.length
        ? { status: "ended" }
        : { currentIndex: next });
    } else if (action === "previous") {
      await updateDoc(roomRef, { currentIndex: Math.max(0, activeTeacherRoom.currentIndex - 1) });
    } else if (action === "end") {
      await updateDoc(roomRef, { status: "ended" });
    }
  } catch (error) {
    toast("Không thể cập nhật phòng: " + error.message);
  }
};

window.copyLiveRoomLink = async function () {
  if (!activeTeacherRoom) return;
  const url = new URL("./", window.location.href);
  url.searchParams.set("room", activeTeacherRoom.code);
  try {
    await navigator.clipboard.writeText(url.href);
    toast("Đã sao chép link tham gia phòng.");
  } catch {
    window.prompt("Sao chép link tham gia phòng:", url.href);
  }
};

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