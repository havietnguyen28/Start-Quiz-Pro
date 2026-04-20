import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js"; // 👈 thêm dòng này

const firebaseConfig = {
  apiKey: "AIzaSyDkW04Fe8PM-nU2RttG1wNSvwbbIAPR9zo",
  authDomain: "quiz-plus-f26e7.firebaseapp.com",
  projectId: "quiz-plus-f26e7",
  storageBucket: "quiz-plus-f26e7.firebasestorage.app",
  messagingSenderId: "526297106758",
  appId: "1:526297106758:web:cef877c46f4259f5267d47"
};

const app = initializeApp(firebaseConfig);

const db = getFirestore(app);
const auth = getAuth(app); // 👈 thêm dòng này

export { db, auth }; // 👈 export auth luôn