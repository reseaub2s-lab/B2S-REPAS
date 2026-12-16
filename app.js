import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, writeBatch, arrayUnion, arrayRemove, deleteField
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import {
  getAuth, onAuthStateChanged, sendPasswordResetEmail, sendEmailVerification,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";

// La configuration Firebase d'une application web n'est pas un secret :
// la securite repose sur les regles Firestore (firestore.rules) et sur App Check.
const firebaseConfig = {
  apiKey: "AIzaSyCxVMelgvx7I1Q5sJ70xP4ActosaKBjNjo",
  authDomain: "b2s-saint-malo.firebaseapp.com",
  projectId: "b2s-saint-malo",
  storageBucket: "b2s-saint-malo.firebasestorage.app",
  messagingSenderId: "828867699068",
  appId: "1:828867699068:web:6ddfcadf684b903ca484f9"
};

// Adresse du compte administrateur (minuscules). Cette valeur ne sert QU'A AFFICHER
// les outils : la vraie protection est dans firestore.rules (meme adresse a y mettre).
const ADMIN_EMAIL = "reseaub2s@gmail.com";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

const DEFAULT_MEMBERS = [
  "ANCEAUME Thierry", "AUZEMERY Franck", "BOUCHARD Yves", "BOUQUET Jean-Charles",
  "BRAULT Jérémy", "BRUGARO Vincent", "CHAMPSAUR Mathieu", "CHOLLET WEYL Aurélie",
  "DELAUNAY Marc", "FERDEAU Quentin", "FONTAINE Frédéric", "FOUVILLE Laurent",
  "HUSSON Laurent", "LE LONS Thomas", "LEREDE Xavier", "LEROUX Erwan",
  "LESACHER Romain", "LEVILLAIN Hans", "MONMARCHE Sébastien", "QUEBRIAC Yann",
  "REBEYROLE Christophe", "TAILLANDIER Thierry"
];

let ALL_MEMBERS = [...DEFAULT_MEMBERS];
let isAdmin = false;
let currentMember = "";
let globalResponses = {};
let unsubscribeResponses = null;

const $ = (id) => document.getElementById(id);
const show = (id) => $(id).classList.remove('hidden');
const hide = (id) => $(id).classList.add('hidden');
const MIN_PASSWORD = 10;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function setMsg(id, text) {
  const el = $(id);
  el.textContent = text || "";
  if (text) el.classList.remove('hidden'); else el.classList.add('hidden');
}
const showError = (t) => { setMsg('user-auth-info', ""); setMsg('user-auth-error', t); };
const showInfo = (t) => { setMsg('user-auth-error', ""); setMsg('user-auth-info', t); };

function nowStamp() {
  const now = new Date();
  return now.toLocaleDateString('fr-FR') + ' à ' + now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function isValidMemberName(name) {
  return name.length >= 2 && name.length <= 60 && !name.includes('/') && !/^\.+$/.test(name) && !/^__.*__$/.test(name);
}

// ---------- Liste des membres ----------
async function loadMembersList() {
  try {
    const snap = await getDoc(doc(db, "b2s_config", "members_list"));
    if (snap.exists() && Array.isArray(snap.data().members)) {
      ALL_MEMBERS = snap.data().members.filter((m) => typeof m === 'string');
    }
  } catch (e) {
    console.error("Erreur chargement liste membres:", e);
  }
  populateMemberSelects();
}

function populateMemberSelects() {
  ['admin-user-select', 'admin-edit-member', 'admin-delete-member-select'].forEach((id) => {
    const sel = $(id);
    if (!sel) return;
    const first = sel.options[0];
    sel.textContent = '';
    if (first) sel.appendChild(first);
    [...ALL_MEMBERS].sort().forEach((member) => {
      const opt = document.createElement('option');
      opt.value = member;
      opt.textContent = member;
      sel.appendChild(opt);
    });
  });
}

// Liste complète à enregistrer : celle de la base, sinon celle écrite ci-dessus.
// Évite qu'un premier ajout ou retrait remplace toute la liste par un seul nom.
async function currentMembersList() {
  const snap = await getDoc(doc(db, "b2s_config", "members_list"));
  const stored = snap.exists() && Array.isArray(snap.data().members) ? snap.data().members : [];
  return stored.length ? stored : [...DEFAULT_MEMBERS];
}

// ---------- Authentification ----------
function authErrorMessage(err) {
  switch (err && err.code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return "E-mail ou mot de passe incorrect.";
    case 'auth/email-already-in-use':
      return "Un compte existe déjà avec cet e-mail : utilisez « Se connecter » ou « Mot de passe oublié ».";
    case 'auth/weak-password':
      return `Mot de passe trop faible (${MIN_PASSWORD} caractères minimum).`;
    case 'auth/too-many-requests':
      return "Trop de tentatives. Réessayez dans quelques minutes.";
    case 'auth/network-request-failed':
      return "Problème de connexion réseau.";
    default:
      return "Une erreur est survenue. Réessayez.";
  }
}

function readCredentials() {
  const email = $('user-email').value.trim().toLowerCase();
  const password = $('user-password').value;
  if (!EMAIL_RE.test(email)) { showError("Veuillez saisir une adresse e-mail valide."); return null; }
  if (!password) { showError("Veuillez saisir un mot de passe."); return null; }
  return { email, password };
}

async function handleLogin(event) {
  event.preventDefault();
  const cred = readCredentials();
  if (!cred) return;
  try {
    await signInWithEmailAndPassword(auth, cred.email, cred.password);
    $('user-password').value = "";
    setMsg('user-auth-error', "");
  } catch (err) {
    console.error("Erreur connexion :", err.code);
    showError(authErrorMessage(err));
  }
}

async function handleSignup() {
  const cred = readCredentials();
  if (!cred) return;
  if (cred.password.length < MIN_PASSWORD) { showError(`Le mot de passe doit contenir au moins ${MIN_PASSWORD} caractères.`); return; }
  try {
    const userCred = await createUserWithEmailAndPassword(auth, cred.email, cred.password);
    await sendEmailVerification(userCred.user);
    $('user-password').value = "";
    showInfo("Compte créé. Un e-mail de vérification vous a été envoyé : cliquez sur le lien qu'il contient.");
  } catch (err) {
    console.error("Erreur création compte :", err.code);
    showError(authErrorMessage(err));
  }
}

async function handleForgot() {
  const email = $('user-email').value.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) { showError("Saisissez d'abord votre adresse e-mail ci-dessus."); return; }
  try {
    await sendPasswordResetEmail(auth, email);
  } catch (err) {
    console.error("Erreur réinitialisation :", err.code);
  }
  // Message volontairement identique que le compte existe ou non
  showInfo("Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d'être envoyé.");
}

async function handleLogout() {
  await signOut(auth);
}

async function resendVerification() {
  try {
    await sendEmailVerification(auth.currentUser);
    alert("E-mail de vérification renvoyé.");
  } catch (err) {
    console.error(err);
    alert("Impossible d'envoyer l'e-mail pour le moment. Réessayez dans quelques minutes.");
  }
}

async function recheckVerified() {
  const user = auth.currentUser;
  if (!user) return;
  await user.reload();
  if (user.emailVerified) {
    await user.getIdToken(true);
    await onUserReady(user);
  } else {
    alert("Adresse toujours non vérifiée. Cliquez d'abord sur le lien reçu par e-mail.");
  }
}

// ---------- Etat connecte / deconnecte ----------
function resetUiLoggedOut() {
  isAdmin = false;
  currentMember = "";
  show('auth-form');
  hide('verify-box');
  hide('authenticated-badge');
  hide('admin-active-box');
  hide('admin-tools-box');
  hide('admin-controls');
  hide('th-actions');
  $('rsvp-form').classList.add('opacity-50', 'pointer-events-none');
  $('rsvp-form').reset();
  toggleGuests(false);
  $('welcome-member').textContent = "Connexion Membre";
  updateDashboard();
}

async function onUserReady(user) {
  hide('auth-form');
  hide('verify-box');
  setMsg('user-auth-error', "");
  setMsg('user-auth-info', "");

  const email = (user.email || "").toLowerCase();
  isAdmin = email === ADMIN_EMAIL;

  // Retrouver le membre rattaché à cet e-mail (zone privée, protégée par les règles)
  currentMember = "";
  try {
    const snap = await getDocs(query(collection(db, "b2s_private"), where("email", "==", email)));
    if (!snap.empty) currentMember = snap.docs[0].id;
  } catch (err) {
    console.error("Erreur recherche du membre :", err.code);
  }

  if (isAdmin) {
    show('admin-active-box');
    show('admin-tools-box');
    show('admin-controls');
    show('th-actions');
  }

  // Bandeau placé hors du formulaire : il n'est plus grisé quand aucun membre n'est rattaché
  const badgeBox = $('authenticated-badge');
  $('rsvp-form').before(badgeBox);
  badgeBox.classList.add('mb-6', 'gap-3', 'flex-wrap');
  const btnOut = $('btn-logout');
  btnOut.textContent = isAdmin ? "Déconnexion administrateur" : "Déconnexion";
  btnOut.className = isAdmin
    ? "text-base sm:text-lg font-bold text-white bg-red-600 hover:bg-red-700 px-5 py-3 rounded-lg shadow-sm transition-colors"
    : "text-xs text-red-600 hover:underline font-medium";

  $('welcome-member').textContent = currentMember ? "Bonjour " + currentMember : "Espace connecté";
  show('authenticated-badge');
  $('logged-user-label').textContent = currentMember
    ? "Connecté(e) : " + currentMember + " (" + email + ")"
    : "Connecté(e) : " + email + " — aucun membre n'est rattaché à cette adresse, contactez l'administrateur.";

  if (currentMember) {
    $('rsvp-form').classList.remove('opacity-50', 'pointer-events-none');
    fillFormFromResponse();
  }
  updateDashboard();
}

function fillFormFromResponse() {
  const resp = globalResponses[currentMember];
  if (!resp) return;
  if (resp.attendance) {
    const radio = document.querySelector(`input[name="attendance"][value="${resp.attendance}"]`);
    if (radio) radio.checked = true;
    toggleGuests(resp.attendance === 'Présent');
  }
  if (resp.hasGuests) {
    $('has-guests').checked = true;
    toggleGuestCount();
    $('guest-number').value = resp.guestNumber || 1;
  }
  $('comment').value = resp.comment || '';
}

function startResponsesListener() {
  if (unsubscribeResponses) unsubscribeResponses();
  unsubscribeResponses = onSnapshot(collection(db, "b2s_repas"), (snapshot) => {
    globalResponses = {};
    snapshot.forEach((d) => { globalResponses[d.id] = d.data(); });
    updateDashboard();
  }, (err) => {
    console.error("Erreur lecture réponses :", err.code);
  });
}

// ---------- Formulaire membre ----------
function toggleGuests(isPresent) {
  if (isPresent) {
    show('guests-container');
  } else {
    hide('guests-container');
    $('has-guests').checked = false;
    toggleGuestCount();
  }
}

function toggleGuestCount() {
  if ($('has-guests').checked) {
    show('guest-count-box');
  } else {
    hide('guest-count-box');
    $('guest-number').value = "1";
  }
}

async function submitRsvp(event) {
  event.preventDefault();
  if (!auth.currentUser || !currentMember) {
    alert("Vous devez être connecté(e) avec l'adresse rattachée à votre nom.");
    return;
  }
  const checked = document.querySelector('input[name="attendance"]:checked');
  if (!checked) return;

  const attendance = checked.value;
  const hasGuests = attendance === 'Présent' && $('has-guests').checked;
  const guestNumber = hasGuests ? Math.min(10, Math.max(0, parseInt($('guest-number').value, 10) || 0)) : 0;
  const payload = {
    attendance,
    hasGuests: hasGuests && guestNumber > 0,
    guestNumber,
    comment: $('comment').value.trim().slice(0, 300),
    updatedAt: nowStamp()
  };
  try {
    await setDoc(doc(db, "b2s_repas", currentMember), payload, { merge: true });
    alert("Vos modifications ont bien été enregistrées en ligne !");
  } catch (e) {
    console.error("Erreur d'enregistrement :", e.code);
    alert("Erreur lors de l'enregistrement. Vérifiez votre connexion et votre e-mail vérifié.");
  }
}

// ---------- Fonctions administrateur (les règles Firestore refusent tout non-admin) ----------
function requireAdmin() {
  if (!isAdmin) { alert("Action réservée à l'administrateur."); return false; }
  return true;
}

function adminLoadMemberResponse(member) {
  if (!member) return;
  const data = globalResponses[member] || {};
  $('admin-edit-attendance').value = data.attendance || 'Présent';
  $('admin-edit-guests').value = data.guestNumber || 0;
  $('admin-edit-comment').value = data.comment || '';
}

async function adminSaveMemberResponse() {
  if (!requireAdmin()) return;
  const member = $('admin-edit-member').value;
  if (!member) { alert("Veuillez sélectionner un membre."); return; }
  const attendance = $('admin-edit-attendance').value;
  const guestNumber = Math.min(10, Math.max(0, parseInt($('admin-edit-guests').value, 10) || 0));
  const payload = {
    attendance,
    hasGuests: attendance === 'Présent' && guestNumber > 0,
    guestNumber: attendance === 'Présent' ? guestNumber : 0,
    comment: $('admin-edit-comment').value.trim().slice(0, 300),
    updatedAt: nowStamp() + " (par Admin)"
  };
  try {
    await setDoc(doc(db, "b2s_repas", member), payload, { merge: true });
    alert(`La réponse de ${member} a bien été enregistrée.`);
  } catch (e) {
    console.error("Erreur modification Admin :", e.code);
    alert("Erreur lors de la sauvegarde.");
  }
}

async function adminAddMember() {
  if (!requireAdmin()) return;
  const name = $('admin-new-member').value.trim();
  const email = $('admin-new-member-email').value.trim().toLowerCase();
  if (!isValidMemberName(name)) { alert("Nom invalide (2 à 60 caractères, sans « / »)."); return; }
  if (!EMAIL_RE.test(email)) { alert("Veuillez saisir une adresse e-mail valide."); return; }

  const exists = ALL_MEMBERS.includes(name);
  if (exists && !confirm(`"${name}" existe déjà. Mettre à jour son adresse e-mail ?`)) return;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "b2s_private", name), { email });
    const members = [...new Set([...(await currentMembersList()), name])];
    batch.set(doc(db, "b2s_config", "members_list"), { members }, { merge: true });
    await batch.commit();
    if (!exists) ALL_MEMBERS.push(name);
    populateMemberSelects();
    updateDashboard();
    $('admin-new-member').value = "";
    $('admin-new-member-email').value = "";
    alert(exists ? `E-mail de ${name} mis à jour.` : `Le membre ${name} a été ajouté.`);
  } catch (e) {
    console.error("Erreur ajout membre :", e.code);
    alert("Erreur lors de l'ajout du membre.");
  }
}

async function adminDeleteMember() {
  if (!requireAdmin()) return;
  const member = $('admin-delete-member-select').value;
  if (!member) { alert("Veuillez sélectionner un membre à supprimer."); return; }
  if (!confirm(`PREMIÈRE CONFIRMATION :\nSupprimer le membre "${member}" ?`)) return;
  if (!confirm(`DOUBLE CONFIRMATION :\nCela effacera aussi sa réponse et son e-mail enregistré.\n(Son compte de connexion devra être supprimé à part dans la console Firebase.)\n\nConfirmer définitivement ?`)) return;
  try {
    const batch = writeBatch(db);
    const members = (await currentMembersList()).filter((m) => m !== member);
    batch.set(doc(db, "b2s_config", "members_list"), { members }, { merge: true });
    batch.delete(doc(db, "b2s_repas", member));
    batch.delete(doc(db, "b2s_private", member));
    await batch.commit();
    ALL_MEMBERS = ALL_MEMBERS.filter((m) => m !== member);
    populateMemberSelects();
    updateDashboard();
    alert(`Le membre ${member} a été supprimé.`);
  } catch (e) {
    console.error("Erreur suppression membre :", e.code);
    alert("Erreur lors de la suppression.");
  }
}

async function adminSendResetEmail() {
  if (!requireAdmin()) return;
  const member = $('admin-user-select').value;
  if (!member) { alert("Veuillez sélectionner un membre."); return; }
  try {
    const snap = await getDoc(doc(db, "b2s_private", member));
    const email = snap.exists() ? snap.data().email : null;
    if (!email) { alert("Aucune adresse e-mail enregistrée pour ce membre."); return; }
    await sendPasswordResetEmail(auth, email);
    alert(`E-mail de réinitialisation envoyé à ${email}.`);
  } catch (e) {
    console.error("Erreur admin reset :", e.code);
    alert("Erreur lors de l'envoi du mail.");
  }
}

async function adminDeleteResponse(member) {
  if (!requireAdmin()) return;
  if (!confirm(`Voulez-vous réinitialiser la réponse de ${member} ?`)) return;
  try {
    await deleteDoc(doc(db, "b2s_repas", member));
  } catch (e) {
    console.error("Erreur de suppression :", e.code);
  }
}

async function adminResetAllMeals() {
  if (!requireAdmin()) return;
  if (!confirm("PREMIÈRE CONFIRMATION :\nRéinitialiser les repas de TOUS les membres (présence, invités, commentaires) ?\n\nAvez-vous téléchargé le récapitulatif CSV avant ?")) return;
  if (!confirm("DOUBLE CONFIRMATION :\nToutes les réponses seront effacées définitivement. La liste des membres est conservée.\n\nConfirmer la remise à zéro ?")) return;
  try {
    const snap = await getDocs(collection(db, "b2s_repas"));
    let batch = writeBatch(db);
    let ops = 0;
    for (const d of snap.docs) {
      batch.delete(d.ref);
      ops++;
      if (ops >= 400) { await batch.commit(); batch = writeBatch(db); ops = 0; }
    }
    if (ops > 0) await batch.commit();
    alert(`Remise à zéro terminée : ${snap.size} réponse(s) effacée(s).`);
  } catch (e) {
    console.error("Erreur remise à zéro :", e.code);
    alert("Erreur pendant la remise à zéro.");
  }
}

let eventOverride = null;

function formatEventDate(dateStr, timeStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || "");
  const t = /^(\d{2}):(\d{2})$/.exec(timeStr || "");
  if (!m || !t) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (isNaN(d.getTime())) return null;
  const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  return { date: d, text: "Repas du " + d.toLocaleDateString('fr-FR', options) + "\nà " + t[1] + "h" + t[2] };
}

function refreshEventDate() {
  let text = getNextEventDate();
  if (eventOverride) {
    const f = formatEventDate(eventOverride.date, eventOverride.time);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (f && f.date >= today) text = f.text;
  }
  $('event-date').textContent = text;
}

function startEventListener() {
  onSnapshot(doc(db, "b2s_config", "event"), (snap) => {
    eventOverride = snap.exists() ? snap.data() : null;
    refreshEventDate();
    const dInput = $('admin-event-date');
    const tInput = $('admin-event-time');
    if (dInput && tInput && eventOverride) {
      dInput.value = eventOverride.date || "";
      tInput.value = eventOverride.time || "12:30";
    }
  }, (err) => {
    console.error("Erreur lecture date du repas :", err.code);
  });
}

async function adminSaveEventDate() {
  if (!requireAdmin()) return;
  const date = $('admin-event-date').value;
  const time = $('admin-event-time').value || "12:30";
  if (!formatEventDate(date, time)) { alert("Veuillez choisir une date et une heure valides."); return; }
  try {
    await setDoc(doc(db, "b2s_config", "event"), { date, time, updatedAt: nowStamp() });
    alert("La date du repas a bien été enregistrée.");
  } catch (e) {
    console.error("Erreur enregistrement date du repas :", e.code);
    alert("Erreur lors de l'enregistrement de la date du repas.");
  }
}

async function adminResetEventDate() {
  if (!requireAdmin()) return;
  if (!confirm("Revenir à la date automatique (dernier vendredi du mois à 12h30) ?")) return;
  try {
    await deleteDoc(doc(db, "b2s_config", "event"));
    $('admin-event-date').value = "";
    $('admin-event-time').value = "12:30";
    alert("Retour à la date automatique.");
  } catch (e) {
    console.error("Erreur retour date automatique :", e.code);
    alert("Erreur lors du retour à la date automatique.");
  }
}

function csvCell(value) {
  let s = String(value ?? "").replace(/[\r\n]+/g, " ");
  // Neutralise les formules Excel (=, +, -, @)
  if (/^[=+\-@\t]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

function exportToCSV() {
  if (!requireAdmin()) return;
  let presentsCount = 0, guestsCount = 0, absentsCount = 0, pendingCount = 0;
  ALL_MEMBERS.forEach((member) => {
    const data = globalResponses[member];
    if (data && data.attendance) {
      if (data.attendance === 'Présent') { presentsCount++; guestsCount += (data.guestNumber || 0); }
      else if (data.attendance === 'Absent') { absentsCount++; }
    } else {
      pendingCount++;
    }
  });
  const totalPersons = presentsCount + guestsCount;

  let csv = "﻿";
  csv += `${csvCell("RECAPITULATIF REPAS B2S SAINT-MALO")};${csvCell("Généré le : " + nowStamp())}\n`;
  csv += `${csvCell("Total Membres Présents")};${csvCell(presentsCount)}\n`;
  csv += `${csvCell("Total Invités")};${csvCell(guestsCount)}\n`;
  csv += `${csvCell("TOTAL COMPLET PERSONNES PRESENTES (Membres + Invités)")};${csvCell(totalPersons)}\n`;
  csv += `${csvCell("Total Membres Absents")};${csvCell(absentsCount)}\n`;
  csv += `${csvCell("En attente de réponse")};${csvCell(pendingCount)}\n\n`;
  csv += "Membre;Statut;Invités;Commentaire;Date et Heure de Mise à jour\n";

  [...ALL_MEMBERS].sort().forEach((member) => {
    const data = globalResponses[member] || { attendance: "En attente", guestNumber: 0, comment: "", updatedAt: "" };
    csv += [member, data.attendance, data.guestNumber || 0, data.comment || "", data.updatedAt || ""].map(csvCell).join(";") + "\n";
  });

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "b2s_repas_recapitulatif_complet.csv";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// ---------- Affichage (aucun innerHTML : tout passe par textContent) ----------
function badge(text, classes) {
  const span = document.createElement('span');
  span.className = "px-2.5 py-1 rounded-full text-xs font-semibold " + classes;
  span.textContent = text;
  return span;
}

function cell(className, content) {
  const td = document.createElement('td');
  td.className = className;
  if (content instanceof Node) td.appendChild(content); else td.textContent = content;
  return td;
}

function updateDashboard() {
  const tbody = $('responses-table-body');
  if (!tbody) return;
  tbody.textContent = '';

  let presentsCount = 0, guestsCount = 0, absentsCount = 0;

  [...ALL_MEMBERS].sort().forEach((member) => {
    const data = globalResponses[member];
    let status;
    let guestText = '-';
    let commentText = '-';

    if (data && data.attendance) {
      if (data.attendance === 'Présent') {
        presentsCount++;
        guestsCount += (data.guestNumber || 0);
        status = badge("Présent(e)", "bg-green-100 text-green-800");
      } else {
        absentsCount++;
        status = badge("Absent(e)", "bg-red-100 text-red-800");
      }
      guestText = (data.guestNumber > 0) ? `+ ${data.guestNumber} invité(e)(s)` : 'Aucun';
      commentText = data.comment || '-';
    } else {
      status = badge("En attente", "bg-slate-100 text-slate-500");
    }

    const tr = document.createElement('tr');
    tr.className = "hover:bg-slate-50";
    tr.appendChild(cell("p-3 font-medium text-slate-800", member));
    tr.appendChild(cell("p-3", status));
    tr.appendChild(cell("p-3 text-slate-600", guestText));
    tr.appendChild(cell("p-3 text-slate-500 italic text-xs", commentText));

    if (isAdmin) {
      const td = document.createElement('td');
      td.className = "p-3";
      if (data) {
        const btn = document.createElement('button');
        btn.type = "button";
        btn.className = "text-red-600 hover:text-red-800 text-xs bg-red-50 hover:bg-red-100 px-2.5 py-1 rounded font-medium";
        btn.textContent = "Réinitialiser";
        btn.addEventListener('click', () => adminDeleteResponse(member));
        td.appendChild(btn);
      }
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  });

  $('stat-presents').textContent = presentsCount;
  $('stat-guests').textContent = guestsCount;
  $('stat-total-repas').textContent = presentsCount + guestsCount;
  $('stat-absents').textContent = absentsCount;
}

function getNextEventDate() {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth();

  let lastDay = new Date(year, month + 1, 0);
  let diff = (lastDay.getDay() + 2) % 7;
  let lastFridayDate = new Date(year, month, lastDay.getDate() - diff);

  if (now > lastFridayDate) {
    month++;
    if (month > 11) { month = 0; year++; }
    lastDay = new Date(year, month + 1, 0);
    diff = (lastDay.getDay() + 2) % 7;
    lastFridayDate = new Date(year, month, lastDay.getDate() - diff);
  }
  const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
  return `Repas du ${lastFridayDate.toLocaleDateString('fr-FR', options)}\nà 12h30`;
}

// ---------- Initialisation ----------
function bindEvents() {
  $('auth-form').addEventListener('submit', handleLogin);
  $('btn-signup').addEventListener('click', handleSignup);
  $('btn-forgot').addEventListener('click', handleForgot);
  $('btn-logout').addEventListener('click', handleLogout);
  $('btn-verify-logout').addEventListener('click', handleLogout);
  $('btn-resend-verification').addEventListener('click', resendVerification);
  $('btn-check-verified').addEventListener('click', recheckVerified);
  $('rsvp-form').addEventListener('submit', submitRsvp);
  document.querySelectorAll('input[name="attendance"]').forEach((r) => {
    r.addEventListener('click', () => toggleGuests(r.value === 'Présent'));
  });
  $('has-guests').addEventListener('change', toggleGuestCount);
  $('btn-toggle-admin-tools').addEventListener('click', () => $('admin-tools-box').classList.toggle('hidden'));
  $('admin-edit-member').addEventListener('change', (e) => adminLoadMemberResponse(e.target.value));
  $('btn-admin-save').addEventListener('click', adminSaveMemberResponse);
  $('btn-admin-add').addEventListener('click', adminAddMember);
  $('btn-admin-delete').addEventListener('click', adminDeleteMember);
  $('btn-admin-reset').addEventListener('click', adminSendResetEmail);
  const btnResetAll = $('btn-admin-reset-all');
  if (btnResetAll) btnResetAll.addEventListener('click', adminResetAllMeals);
  const btnSaveEvent = $('btn-admin-save-event');
  if (btnSaveEvent) btnSaveEvent.addEventListener('click', adminSaveEventDate);
  const btnResetEvent = $('btn-admin-reset-event');
  if (btnResetEvent) btnResetEvent.addEventListener('click', adminResetEventDate);
  $('btn-export').addEventListener('click', exportToCSV);

  // Repli si une image ne charge pas (remplace l'ancien attribut inline onerror)
  document.querySelectorAll('img').forEach((img) => {
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; }, { once: true });
  });
}

window.addEventListener('DOMContentLoaded', () => {
  bindEvents();
  // Evite que le clavier / le curseur se place tout seul sur le champ e-mail à l'arrivée (page qui remonte)
  let userInteracted = false;
  ['pointerdown', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, () => { userInteracted = true; }, { once: true, passive: true }));
  const calmStart = () => {
    if (userInteracted) return;
    const a = document.activeElement;
    if (a && a !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur();
    window.scrollTo(0, 0);
  };
  [0, 200, 600, 1200, 2500].forEach((ms) => setTimeout(calmStart, ms));
  refreshEventDate();
  populateMemberSelects();
  updateDashboard();
  // Lecture publique : la liste et les réponses s'affichent sans connexion
  loadMembersList().then(updateDashboard);
  startResponsesListener();
  startEventListener();

  onAuthStateChanged(auth, async (user) => {
    if (!user) { resetUiLoggedOut(); return; }
    if (!user.emailVerified) {
      resetUiLoggedOut();
      hide('auth-form');
      show('verify-box');
      return;
    }
    await user.getIdToken(true);
    await onUserReady(user);
  });
});
