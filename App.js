import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Modal,
  NativeModules,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

/* ------------------------------------------------------------------ */
/* Theme                                                               */
/* ------------------------------------------------------------------ */

const C = {
  bg: '#060F16',
  bgDeep: '#04101A',
  panel: '#0B1B26',
  card: 'rgba(255,255,255,0.045)',
  border: 'rgba(255,255,255,0.09)',
  teal: '#2EE6C5',
  blue: '#5B8CFF',
  amber: '#FFC466',
  red: '#FF7A8A',
  green: '#6EE7A8',
  text: '#EAF4FF',
  muted: '#8FA6B8',
  dim: '#5E7688',
};

const NATIVE = Platform.OS !== 'web';

const RISK = {
  normal: { label: 'Normal', color: C.blue },
  bon_payeur: { label: 'Bon payeur', color: C.green },
  petit_commercant: { label: 'Petit commerçant', color: C.teal },
  retard_recent: { label: 'Retard récent', color: C.red },
  a_verifier: { label: 'À vérifier', color: C.amber },
};

const LOAN_TONE = {
  pending: C.amber,
  approved: C.teal,
  active: C.teal,
  repaid: C.green,
  rejected: C.red,
};

const TABS = [
  { id: 'home', label: 'Accueil', icon: '⌂' },
  { id: 'members', label: 'Membres', icon: '◎' },
  { id: 'credit', label: 'Crédit', icon: '↗' },
  { id: 'agents', label: 'Agents', icon: '✧' },
];

/* Adresse de l’API.
 *
 * En production / déploiement, définir EXPO_PUBLIC_API_URL dans l’environnement
 * de build (EAS, Vercel, Docker, etc.) :
 *
 *   EXPO_PUBLIC_API_URL=https://facekredi-sable.vercel.app
 *
 * Sans variable d’environnement, l’application utilise l’API de production
 * (fonctionne dans Expo Go / Snack). Le backend local n’est utilisé que sur
 * localhost ou sur une IP de réseau local.
 */
function readApiEnv() {
  if (typeof process === 'undefined' || !process.env) return '';
  return String(
    process.env.EXPO_PUBLIC_API_URL ||
      process.env.EXPO_PUBLIC_FACEKREDI_API_URL ||
      ''
  ).trim();
}

function cleanBase(value) {
  let base = String(value || '').trim();
  if (!base) return '';
  if (!/^https?:\/\//i.test(base)) base = 'http://' + base;
  base = base.replace(/\/+$/, '');
  // L’application ajoute elle-même /api/... : on évite /api/api/...
  if (/\/api$/i.test(base)) base = base.slice(0, -4).replace(/\/+$/, '');
  return base;
}

function readDevHostApi() {
  // Expo Go expose l’adresse du serveur de développement : on en déduit
  // automatiquement l’IP du PC, même si elle change de réseau. On ne le fait
  // que pour une adresse de réseau local ; sinon (Snack, tunnel Expo) on
  // utilise l’API de production.
  try {
    const scriptURL =
      (NativeModules.SourceCode && NativeModules.SourceCode.scriptURL) || '';
    const match = String(scriptURL).match(/:\/\/([^/:]+)/);
    const host = match ? match[1] : '';
    const isPrivate =
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
    if (isPrivate) {
      return 'http://' + host + ':8000';
    }
  } catch (e) {}
  return '';
}

function webApiBase() {
  // Export web déployé (Vercel) : l'API serverless est servie sur la même
  // origine que l'application. Sur un poste local on garde le backend local ;
  // dans l'éditeur Snack / le runtime Expo on vise l'API de production.
  try {
    if (typeof window !== 'undefined' && window.location) {
      const host = String(window.location.hostname || '').toLowerCase();
      const isLocal = host === 'localhost' || host === '127.0.0.1';
      const isSnackHost =
        host.endsWith('.expo.dev') ||
        host.endsWith('.expo.io') ||
        host.endsWith('.eascdn.net');
      if (isLocal) return LOCAL_WEB_API;
      if (isSnackHost) return PROD_API_URL;
      if (window.location.origin) {
        return window.location.origin;
      }
    }
  } catch (e) {}
  return PROD_API_URL;
}

const ENV_API_URL = cleanBase(readApiEnv());
const PROD_API_URL = 'https://facekredi-sable.vercel.app';
const LOCAL_WEB_API = 'http://127.0.0.1:8000';
const DEV_HOST_API = Platform.OS === 'web' ? '' : readDevHostApi();
const DEFAULT_API =
  ENV_API_URL ||
  (Platform.OS === 'web' ? webApiBase() : DEV_HOST_API || PROD_API_URL);

const DEMO_PROFILES = [
  {
    full_name: 'Aminata Diallo',
    phone: '+221 77 412 88 10',
    business: 'Tissus & prêt-à-porter',
    city: 'Dakar',
    risk_profile: 'bon_payeur',
    savings: 420,
    loan: { amount: 150, months: 3, approve: true, repay: true },
  },
  {
    full_name: 'Moussa Traoré',
    phone: '+225 07 08 44 21',
    business: 'Atelier de menuiserie',
    city: 'Abidjan',
    risk_profile: 'normal',
    savings: 180,
    loan: { amount: 300, months: 6, approve: false, repay: false },
  },
  {
    full_name: 'Grâce Kabila',
    phone: '+243 81 233 90 07',
    business: 'Alimentation générale',
    city: 'Kinshasa',
    risk_profile: 'petit_commercant',
    savings: 95,
    loan: null,
  },
];

/* ------------------------------------------------------------------ */
/* Helpers + API                                                       */
/* ------------------------------------------------------------------ */

let seq = 0;
const uid = () => 'fk-' + (++seq) + '-' + Date.now();

function fmt(value, dec = 0) {
  const n = Number(value) || 0;
  const parts = n.toFixed(dec).split('.');
  const int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return parts[1] ? int + ',' + parts[1] : int;
}

const money = (n, dec = 0) => fmt(n, dec) + ' $';

function initials(name) {
  return String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function clock() {
  const d = new Date();
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function formatWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return String(iso).slice(11, 16) || String(iso).slice(0, 10);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return pad(d.getHours()) + ':' + pad(d.getMinutes());
  return pad(d.getDate()) + '/' + pad(d.getMonth() + 1);
}

function riskLabel(id) {
  return (RISK[id] || RISK.normal).label;
}

function toneColor(tone) {
  if (tone === 'blue') return C.blue;
  if (tone === 'amber') return C.amber;
  if (tone === 'red') return C.red;
  if (tone === 'green') return C.green;
  return C.teal;
}

function errorMessage(e) {
  if (e && e.message) return e.message;
  return String(e || 'Erreur inconnue');
}

function friendlyError(e) {
  const msg = errorMessage(e);
  if (/abort|délai|timeout/i.test(msg)) {
    return 'Délai dépassé. Vérifiez que le service répond et réessayez.';
  }
  if (/failed to fetch|network request failed|load failed|networkerror|fetcherror/i.test(msg)) {
    return 'Service injoignable. Vérifiez la connexion et réessayez.';
  }
  return msg;
}

function confirmAction(title, message) {
  if (Platform.OS === 'web') {
    let ok = true;
    try {
      if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
        ok = window.confirm(title + '\n\n' + message);
      }
    } catch (e) {
      ok = true;
    }
    return Promise.resolve(ok);
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Annuler', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Supprimer', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}

function parseNum(value) {
  const cleaned = String(value == null ? '' : value).replace(',', '.').replace(/[^0-9.\-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function suggestedTotal(amount, months, rate) {
  const a = parseNum(amount);
  const d = parseNum(months);
  const r = parseNum(rate);
  if (a <= 0 || d <= 0 || r < 0) return 0;
  const total = d >= 12 ? a * (1 + r / 100) * (d / 12) : a * (1 + (r / 100) * d / 12);
  return Math.round(total * 100) / 100;
}

function normalizeBase(value) {
  const base = cleanBase(value);
  if (!base) throw new Error('Renseignez l’adresse du serveur.');
  return base;
}

async function apiRequest(base, path, opts) {
  const options = opts || {};
  const url = normalizeBase(base) + path;
  const canAbort = typeof AbortController !== 'undefined';
  const controller = canAbort ? new AbortController() : null;
  const timer = setTimeout(() => {
    if (controller) controller.abort();
  }, 12000);

  try {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: Object.assign({ Accept: 'application/json', 'Content-Type': 'application/json' }, options.headers || {}),
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller ? controller.signal : undefined,
    });
    const raw = await res.text();
    let data = {};
    if (raw) {
      try {
        data = JSON.parse(raw);
      } catch (parseError) {
        throw new Error('Réponse inattendue du service (HTTP ' + res.status + ').');
      }
    }
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || data.details || 'HTTP ' + res.status);
    }
    return data;
  } catch (e) {
    throw new Error(friendlyError(e));
  } finally {
    clearTimeout(timer);
  }
}

function makeDescriptor() {
  const out = [];
  for (let i = 0; i < 64; i += 1) out.push(Math.random() * 2 - 1);
  return out;
}

/* Caméra du navigateur.
 *
 * Sur le web (Vercel, Expo web), expo-image-picker ouvre un sélecteur de
 * fichiers au lieu de la caméra. On utilise donc directement la webcam via
 * getUserMedia, dans une fenêtre dédiée qui s’ouvre automatiquement et prend
 * la photo toute seule après un court compte à rebours.
 *
 * Sur mobile natif (Expo Go), expo-image-picker ouvre déjà l’appareil photo.
 */
let webCameraOpen = null;
let webCameraPending = null;

function requestWebCamera() {
  return new Promise((resolve) => {
    if (Platform.OS !== 'web' || typeof webCameraOpen !== 'function') {
      resolve(null);
      return;
    }
    if (webCameraPending) {
      const previous = webCameraPending;
      webCameraPending = null;
      previous.resolve(null);
    }
    webCameraPending = { resolve };
    webCameraOpen(true);
  });
}

function closeWebCamera(asset) {
  const pending = webCameraPending;
  webCameraPending = null;
  if (typeof webCameraOpen === 'function') webCameraOpen(false);
  if (pending) pending.resolve(asset || null);
}

function cancelWebCamera() {
  if (webCameraPending) closeWebCamera(null);
}

async function captureFacePhoto() {
  if (Platform.OS === 'web') {
    const shot = await requestWebCamera();
    if (!shot) return null;
    return shot;
  }
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    throw new Error('Autorisez l’accès à la caméra pour capturer la Face ID.');
  }
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    cameraType: 'front',
    allowsEditing: false,
    quality: 0.7,
    base64: true,
    exif: false,
  });
  if (!result || result.canceled) return null;
  const asset = result.assets && result.assets[0];
  if (!asset || !asset.uri) throw new Error('Aucune photo n’a été capturée.');
  return prepareFaceAsset(asset);
}

async function prepareFaceAsset(asset) {
  // Face++ limite l’image envoyée à 2 Mo. On redimensionne et on compresse
  // avant l’envoi pour rester sous cette limite quel que soit l’appareil.
  try {
    const width = asset.width && asset.width > 1024 ? 1024 : asset.width;
    const actions = width ? [{ resize: { width } }] : [];
    const prepared = await ImageManipulator.manipulateAsync(asset.uri, actions, {
      compress: 0.7,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    });
    return {
      ...asset,
      uri: prepared.uri,
      width: prepared.width,
      height: prepared.height,
      base64: prepared.base64 || asset.base64,
      mimeType: 'image/jpeg',
    };
  } catch (e) {
    // Si le redimensionnement échoue, on garde la capture d’origine.
    return asset;
  }
}

function faceCapturePayload(asset) {
  return {
    image_base64: asset && asset.base64 ? asset.base64 : undefined,
    mime_type: (asset && asset.mimeType) || 'image/jpeg',
    quality: 0.9,
    liveness_ok: true,
  };
}

function txTone(kind) {
  const k = String(kind || '');
  if (k.indexOf('face') >= 0 || k === 'member_created') return 'blue';
  if (k.indexOf('loan') >= 0) return 'amber';
  if (k.indexOf('savings') >= 0) return 'green';
  return 'teal';
}

function txLabel(t) {
  if (t.details) return String(t.details);
  const k = String(t.kind || 'operation');
  if (k === 'savings_deposit') return 'Dépôt épargne';
  if (k === 'face_enrolled') return 'Face ID enrôlée';
  if (k === 'member_created') return 'Profil créé';
  if (k === 'loan_requested') return 'Demande de prêt';
  if (k === 'loan_active') return 'Prêt approuvé';
  if (k === 'loan_rejected') return 'Prêt refusé';
  if (k === 'loan_repayment') return 'Remboursement prêt';
  return k;
}

function mapTx(t) {
  return {
    id: 'tx-' + (t.id || uid()),
    label: txLabel(t),
    when: formatWhen(t.created_at),
    kind: String(t.kind || 'operation'),
    tone: txTone(t.kind),
  };
}

function loanTotal(loan, amount, months) {
  if (loan && loan.total_due) return Number(loan.total_due);
  const a = Number(amount || (loan && loan.amount) || 0);
  const d = Number(months || (loan && loan.duration_months) || 1);
  const r = Number((loan && loan.interest_rate) || 5);
  return Math.round(a * (1 + (r / 100) * (d / 12)) * 100) / 100;
}

function mapLoan(l) {
  const amount = Number(l.amount) || 0;
  const duration = Number(l.duration_months) || 1;
  const total = loanTotal(l, amount, duration);
  return {
    id: l.id,
    amount,
    duration,
    status: l.status || 'pending',
    rate: Number(l.interest_rate) || 0,
    monthly: Math.round((total / duration) * 100) / 100,
    total,
    reason: l.reason || '',
  };
}

function mapMember(raw) {
  const m = raw.member || {};
  return {
    id: m.id,
    name: m.full_name || 'Membre',
    phone: m.phone || '',
    business: m.business || 'Activité non renseignée',
    city: m.city || 'Ville non renseignée',
    risk: m.risk_profile || 'normal',
    face: !!raw.has_face,
    savings: Number(raw.savings_balance) || 0,
    loans: (raw.loans || []).map(mapLoan),
    tx: (raw.transactions || []).map(mapTx),
    raw,
  };
}

function mapActivity(t) {
  return {
    id: 'act-' + (t.id || uid()),
    text: (t.full_name ? t.full_name + ' · ' : '') + txLabel(t),
    when: formatWhen(t.created_at),
    tone: txTone(t.kind),
  };
}

function mapSim(s) {
  if (!s) return null;
  return {
    rate: Number(s.interest_rate) || 0,
    total: Number(s.total_due) || 0,
    monthly: Number(s.monthly_payment) || 0,
    score: Number(s.risk_score) || 0,
    level: String(s.risk_level || 'moyen').replace('eleve', 'élevé'),
    rec: s.recommendation || 'etudier',
    suggested: Number(s.suggested_amount) || 0,
    reasons: s.reasons || [],
  };
}

/* ------------------------------------------------------------------ */
/* Primitives                                                          */
/* ------------------------------------------------------------------ */

function Badge({ children, color }) {
  return (
    <View style={[st.badge, { backgroundColor: color + '22', borderColor: color + '55' }]}>
      <Text style={[st.badgeText, { color }]}>{children}</Text>
    </View>
  );
}

function Btn({ label, icon, onPress, kind = 'primary', small, disabled, loading, style }) {
  const primary = kind === 'primary';
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={inactive ? undefined : onPress}
      style={({ pressed }) => [
        st.btn,
        primary ? st.btnPrimary : st.btnGhost,
        small && st.btnSmall,
        inactive && { opacity: 0.45 },
        pressed && !inactive && { opacity: 0.72 },
        style,
      ]}
    >
      <Text style={[st.btnText, { color: primary ? '#04231F' : C.text }]} numberOfLines={1}>
        {loading ? 'Traitement…' : icon ? icon + '  ' + label : label}
      </Text>
    </Pressable>
  );
}

function Chip({ label, active, onPress, color = C.teal }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        st.chip,
        active && { borderColor: color, backgroundColor: color + '1F' },
        pressed && { opacity: 0.75 },
      ]}
    >
      <Text style={[st.chipText, active && { color, fontWeight: '800' }]}>{label}</Text>
    </Pressable>
  );
}

function Field({ label, value, onChangeText, placeholder, keyboardType }) {
  return (
    <View style={st.field}>
      <Text style={st.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={C.dim}
        style={st.input}
        keyboardType={keyboardType || 'default'}
        autoCapitalize="words"
      />
    </View>
  );
}

function ScanRing({ size = 200, done = false }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (done) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1500,
          easing: Easing.out(Easing.ease),
          useNativeDriver: NATIVE,
        }),
        Animated.timing(pulse, { toValue: 0, duration: 0, useNativeDriver: NATIVE }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [done, pulse]);

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1.18] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] });

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {!done && (
        <Animated.View
          style={{
            position: 'absolute',
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 2,
            borderColor: C.teal,
            transform: [{ scale }],
            opacity,
          }}
        />
      )}
      <View
        style={{
          width: size * 0.76,
          height: size * 0.76,
          borderRadius: size / 2,
          borderWidth: 1,
          borderColor: 'rgba(46,230,197,0.35)',
          backgroundColor: 'rgba(46,230,197,0.06)',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontSize: size * 0.2, color: done ? C.green : C.teal }}>{done ? '✓' : '◎'}</Text>
        <Text style={{ color: C.muted, fontSize: 10, letterSpacing: 1.8, marginTop: 4 }}>
          {done ? 'FACE ID' : 'SCAN'}
        </Text>
      </View>
    </View>
  );
}

function Header({ onScan }) {
  return (
    <View style={st.header}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={st.logo}>
          <Text style={st.logoText}>FK</Text>
        </View>
        <View style={{ marginLeft: 11 }}>
          <Text style={st.brand}>FaceKredi</Text>
          <Text style={st.brandSub}>Microfinance sécurisée</Text>
        </View>
      </View>
      <Pressable onPress={onScan} style={({ pressed }) => [st.scanBtn, pressed && { opacity: 0.7 }]}>
        <Text style={{ color: C.teal, fontSize: 13, fontWeight: '800' }}>◎  Scan</Text>
      </Pressable>
    </View>
  );
}

function TabBar({ tab, onChange }) {
  return (
    <View style={st.tabBar}>
      {TABS.map((t) => {
        const active = tab === t.id;
        return (
          <Pressable key={t.id} onPress={() => onChange(t.id)} style={st.tabItem}>
            <Text style={[st.tabIcon, { color: active ? C.teal : C.dim }]}>{t.icon}</Text>
            <Text style={[st.tabLabel, { color: active ? C.teal : C.dim }]}>{t.label}</Text>
            <View style={[st.tabDot, { opacity: active ? 1 : 0 }]} />
          </Pressable>
        );
      })}
    </View>
  );
}

function SectionHead({ title, hint, right }) {
  return (
    <View style={[st.rowBetween, { marginBottom: 12, marginTop: 4 }]}>
      <View style={{ flex: 1 }}>
        <Text style={st.screenTitle}>{title}</Text>
        {hint ? <Text style={st.screenHint}>{hint}</Text> : null}
      </View>
      {right}
    </View>
  );
}

function StatTile({ value, label, color = C.teal }) {
  return (
    <View style={st.statTile}>
      <Text style={[st.statValue, { color }]}>{value}</Text>
      <Text style={st.statLabel}>{label}</Text>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Screens                                                             */
/* ------------------------------------------------------------------ */

function HomeScreen({
  members,
  activity,
  scans,
  dash,
  onScan,
  onAdd,
  onSelfRegister,
  onDemo,
  onTab,
  seeding,
}) {
  const totalSavings = dash ? Number(dash.savings_total) || 0 : members.reduce((s, m) => s + m.savings, 0);
  const activeLoans = dash
    ? Number(dash.active_loans) || 0
    : members.reduce(
        (s, m) => s + (m.loans || []).filter((l) => ['active', 'pending', 'approved'].includes(l.status)).length,
        0
      );
  const memberCount = dash ? Number(dash.members) || 0 : members.length;

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={st.scroll}>
      <View style={st.hero}>
        <View style={st.heroGlow} />
        <Text style={st.eyebrow}>PLATEFORME DE MICROFINANCE SÉCURISÉE</Text>
        <Text style={st.heroTitle}>Le visage devient la clé de confiance financière.</Text>
        <Text style={st.heroLead}>
          Enrôlez, identifiez et accompagnez vos membres grâce à la reconnaissance faciale et à un suivi personnalisé
          de leurs projets.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 18 }}>
          <View style={{ flex: 1, minWidth: 135, marginRight: 10 }}>
            <Btn label="Scanner un visage" icon="◎" onPress={onScan} />
          </View>
          <View style={{ flex: 1, minWidth: 135 }}>
            <Btn label="Nouveau membre" icon="+" kind="ghost" onPress={onAdd} />
          </View>
        </View>
        <Pressable onPress={onSelfRegister} style={{ marginTop: 14 }}>
          <Text style={st.link}>Vous êtes nouveau ? Créez votre profil →</Text>
        </Pressable>
      </View>

      <View style={st.statGrid}>
        <StatTile value={String(memberCount)} label="Membres" />
        <StatTile value={money(totalSavings)} label="Épargne totale" color={C.green} />
        <StatTile value={String(activeLoans)} label="Prêts en cours" color={C.amber} />
        <StatTile value={String(scans)} label="Scans faciaux" color={C.blue} />
      </View>

      {members.length === 0 ? (
        <View style={st.card}>
          <Text style={st.cardTitle}>Votre base est vide</Text>
          <Text style={[st.muted, { marginTop: 6 }]}>
            Créez un premier membre avec sa Face ID, ou chargez des profils de démonstration.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 14 }}>
            <View style={{ marginRight: 10, marginBottom: 8 }}>
              <Btn label="Créer un membre" onPress={onAdd} small />
            </View>
            <View style={{ marginRight: 10, marginBottom: 8 }}>
              <Btn label="Je m'inscris" kind="ghost" onPress={onSelfRegister} small />
            </View>
            <View style={{ marginBottom: 8 }}>
              <Btn label="Charger la démo" kind="ghost" onPress={onDemo} small loading={seeding} />
            </View>
          </View>
        </View>
      ) : (
        <View style={st.card}>
          <View style={st.rowBetween}>
            <Text style={st.cardTitle}>Activité récente</Text>
            <Pressable onPress={() => onTab('members')}>
              <Text style={st.link}>Membres →</Text>
            </Pressable>
          </View>
          <View style={{ marginTop: 6 }}>
            {activity.length === 0 ? (
              <Text style={[st.muted, { marginTop: 4 }]}>Aucune activité pour le moment.</Text>
            ) : (
              activity.slice(0, 5).map((a) => (
                <View key={a.id} style={st.actRow}>
                  <View style={[st.actDot, { backgroundColor: toneColor(a.tone) }]} />
                  <Text style={st.actText} numberOfLines={2}>
                    {a.text}
                  </Text>
                  <Text style={st.actWhen}>{a.when}</Text>
                </View>
              ))
            )}
          </View>
        </View>
      )}

      <View style={st.card}>
        <Text style={st.cardTitle}>Le parcours FaceKredi</Text>
        {[
          ['01', 'Capture du visage avec contrôle de présence'],
          ['02', 'Identification ou enrôlement du membre'],
          ['03', 'Analyse du dossier et accompagnement personnalisé'],
          ['04', 'Validation finale par l’opérateur'],
        ].map(([n, text]) => (
          <View key={n} style={st.flowRow}>
            <Text style={st.flowNum}>{n}</Text>
            <Text style={st.flowText}>{text}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

function MembersScreen({ members, onAdd, onSelfRegister, onScan, onOpen, onDemo, seeding }) {
  const [query, setQuery] = useState('');
  const list = members.filter((m) =>
    (m.name + ' ' + m.phone + ' ' + (m.city || '')).toLowerCase().includes(query.toLowerCase())
  );

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={st.scroll}>
      <SectionHead
        title="Membres"
        hint={members.length + ' profil(s) · synchronisés'}
        right={<Btn label="+" small onPress={onAdd} style={{ paddingHorizontal: 18 }} />}
      />

      {members.length === 0 ? (
        <View style={[st.card, { alignItems: 'flex-start' }]}>
          <Text style={st.cardTitle}>Aucun membre enregistré</Text>
          <Text style={[st.muted, { marginTop: 6 }]}>
            Créez un membre : sa capture faciale sera associée à son profil.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 14 }}>
            <View style={{ marginRight: 10, marginBottom: 8 }}>
              <Btn label="Créer un membre" onPress={onAdd} small />
            </View>
            <View style={{ marginRight: 10, marginBottom: 8 }}>
              <Btn label="Je m'inscris" kind="ghost" onPress={onSelfRegister} small />
            </View>
            <View style={{ marginBottom: 8 }}>
              <Btn label="Profils démo" kind="ghost" onPress={onDemo} small loading={seeding} />
            </View>
          </View>
        </View>
      ) : (
        <React.Fragment>
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Rechercher un membre…"
            placeholderTextColor={C.dim}
            style={[st.input, { marginBottom: 14 }]}
          />
          <Pressable onPress={onScan} style={({ pressed }) => [st.scanBanner, pressed && { opacity: 0.8 }]}>
            <Text style={st.scanBannerIcon}>◎</Text>
            <View style={{ flex: 1 }}>
              <Text style={st.scanBannerTitle}>Identifier par reconnaissance faciale</Text>
              <Text style={st.scanBannerSub}>Ouvrez la caméra et laissez le visage être reconnu</Text>
            </View>
            <Text style={{ color: C.teal, fontSize: 18 }}>→</Text>
          </Pressable>

          {list.map((m) => (
            <Pressable
              key={m.id}
              onPress={() => onOpen(m)}
              style={({ pressed }) => [st.memberCard, pressed && { opacity: 0.85 }]}
            >
              <View style={st.avatar}>
                <Text style={st.avatarText}>{initials(m.name)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={st.rowBetween}>
                  <Text style={st.memberName} numberOfLines={1}>
                    {m.name}
                  </Text>
                  <Badge color={(RISK[m.risk] || RISK.normal).color}>{riskLabel(m.risk)}</Badge>
                </View>
                <Text style={st.memberMeta} numberOfLines={1}>
                  {m.city} · {m.phone}
                </Text>
                <View style={[st.rowBetween, { marginTop: 9 }]}>
                  <Text style={st.memberSavings}>{money(m.savings)}</Text>
                  <Text style={{ color: m.face ? C.teal : C.amber, fontSize: 11, fontWeight: '700' }}>
                    {m.face ? '◉ Face ID active' : '○ Sans Face ID'}
                  </Text>
                </View>
              </View>
            </Pressable>
          ))}

          {list.length === 0 ? (
            <Text style={[st.muted, { textAlign: 'center', marginTop: 20 }]}>Aucun résultat pour « {query} ».</Text>
          ) : null}
        </React.Fragment>
      )}
    </ScrollView>
  );
}

function CreditScreen({
  members,
  selectedId,
  onSelect,
  simulation,
  loading,
  error,
  requesting,
  onSimulate,
  onRetry,
  onRequest,
  onAdd,
  onSelfRegister,
}) {
  const [amount, setAmount] = useState('150');
  const [months, setMonths] = useState('3');
  const [rateInput, setRateInput] = useState('');
  const [totalInput, setTotalInput] = useState('');
  const [rateTouched, setRateTouched] = useState(false);
  const [totalTouched, setTotalTouched] = useState(false);
  const member = members.find((m) => m.id === selectedId) || members[0] || null;

  const amountNum = parseNum(amount);
  const monthsNum = Math.floor(parseNum(months));

  // Tant que l'opérateur ne saisit rien, on affiche le taux suggéré par
  // l'analyse et le total recalculé à partir de ce taux. Dès qu'il saisit une
  // valeur, sa saisie est conservée telle quelle.
  const autoRate = simulation ? Number(simulation.rate) || 0 : 0;
  const rateNum = rateTouched ? parseNum(rateInput) : autoRate;
  const rateDisplay = rateTouched ? rateInput : simulation ? String(autoRate) : '';
  const autoTotal = suggestedTotal(amount, months, rateNum);
  const totalNum = totalTouched ? parseNum(totalInput) : autoTotal;
  const totalDisplay = totalTouched ? totalInput : autoTotal > 0 ? String(autoTotal) : '';

  const monthly = totalNum > 0 && monthsNum > 0 ? totalNum / monthsNum : 0;
  const termsReady = !!simulation || (rateTouched && totalTouched);
  const valid = termsReady && amountNum > 0 && monthsNum > 0 && rateNum >= 0 && totalNum > 0;

  // Nouveau membre sélectionné : on repart des valeurs suggérées.
  useEffect(() => {
    setRateTouched(false);
    setTotalTouched(false);
    setRateInput('');
    setTotalInput('');
  }, [member && member.id]);

  useEffect(() => {
    if (!member) {
      onSimulate(null);
      return;
    }
    if (amountNum <= 0 || monthsNum <= 0) return;
    const timer = setTimeout(() => onSimulate(member.id, amountNum, monthsNum), 320);
    return () => clearTimeout(timer);
  }, [member && member.id, amountNum, monthsNum]);

  const recompute = () => {
    setTotalTouched(false);
    setTotalInput('');
  };

  const submit = () => {
    if (!member || !valid) return;
    onRequest(member, { amount: amountNum, months: monthsNum, rate: rateNum, total: totalNum });
  };

  if (!member) {
    return (
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={st.scroll}>
        <SectionHead title="Simulateur de crédit" hint="Estimation personnalisée" />
        <View style={st.card}>
          <Text style={st.cardTitle}>Aucun membre à analyser</Text>
          <Text style={[st.muted, { marginTop: 6 }]}>
            Créez un membre avec sa Face ID pour lancer une simulation de prêt.
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 14 }}>
            <View style={{ marginRight: 10, marginBottom: 8 }}>
              <Btn label="Créer un membre" onPress={onAdd} small />
            </View>
            <View style={{ marginBottom: 8 }}>
              <Btn label="Je m'inscris" kind="ghost" onPress={onSelfRegister} small />
            </View>
          </View>
        </View>
      </ScrollView>
    );
  }

  const sim = simulation;
  const scoreColor = sim && sim.score >= 65 ? C.green : sim && sim.score >= 45 ? C.amber : C.red;
  const recColor = sim && sim.rec === 'approuver' ? C.green : sim && sim.rec === 'etudier' ? C.amber : C.red;
  const recLabel = sim && sim.rec === 'approuver' ? 'Approuver' : sim && sim.rec === 'etudier' ? 'Étudier' : 'Prudence';

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={st.scroll}>
      <SectionHead title="Simulateur de crédit" hint="Estimation personnalisée" />

      <Text style={st.selectorLabel}>Membre analysé</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 4 }}>
        {members.map((m) => (
          <Chip key={m.id} label={m.name} active={m.id === member.id} onPress={() => onSelect(m.id)} />
        ))}
      </ScrollView>

      <View style={st.card}>
        <Field
          label="Montant demandé ($)"
          value={amount}
          onChangeText={(v) => setAmount(String(v).replace(/[^0-9.,]/g, ''))}
          placeholder="Ex. 150"
          keyboardType="numeric"
        />
        <Field
          label="Délai de remboursement (mois)"
          value={months}
          onChangeText={(v) => setMonths(String(v).replace(/[^0-9]/g, ''))}
          placeholder="Ex. 3"
          keyboardType="numeric"
        />
        <Field
          label="Pourcentage à rembourser (%)"
          value={rateDisplay}
          onChangeText={(v) => {
            setRateTouched(true);
            setRateInput(String(v).replace(/[^0-9.,]/g, ''));
          }}
          placeholder="Ex. 5"
          keyboardType="numeric"
        />
        <Field
          label="Total à rembourser ($)"
          value={totalDisplay}
          onChangeText={(v) => {
            setTotalTouched(true);
            setTotalInput(String(v).replace(/[^0-9.,]/g, ''));
          }}
          placeholder="Total convenu avec le membre"
          keyboardType="numeric"
        />
        <View style={[st.rowBetween, { marginTop: 4 }]}>
          <Text style={st.muted}>Mensualité calculée</Text>
          <Text style={st.valueText}>{money(monthly, 2)}</Text>
        </View>
        <Pressable onPress={recompute} style={{ marginTop: 10 }}>
          <Text style={st.link}>Recalculer le total automatiquement</Text>
        </Pressable>
      </View>

      {loading && !sim ? (
        <View style={st.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <ActivityIndicator color={C.teal} />
            <Text style={[st.muted, { marginLeft: 12 }]}>Analyse du risque en cours…</Text>
          </View>
        </View>
      ) : null}

      {!loading && error ? (
        <View style={[st.card, { borderColor: 'rgba(255,122,138,0.35)' }]}>
          <Text style={[st.errorText, { marginBottom: 10 }]}>{error}</Text>
          <Btn label="Réessayer" kind="ghost" small onPress={onRetry} />
        </View>
      ) : null}

      {sim ? (
        <React.Fragment>
          <View style={[st.card, { backgroundColor: 'rgba(46,230,197,0.06)', borderColor: 'rgba(46,230,197,0.25)' }]}>
            <Text style={st.selectorLabel}>Conditions du prêt</Text>
            <Text style={st.bigAmount}>{money(monthly, 2)}</Text>
            <View style={[st.rowBetween, { marginTop: 10 }]}>
              <Text style={st.muted}>Total à rembourser</Text>
              <Text style={st.valueText}>{money(totalNum, 2)}</Text>
            </View>
            <View style={[st.rowBetween, { marginTop: 6 }]}>
              <Text style={st.muted}>Pourcentage convenu</Text>
              <Text style={st.valueText}>{fmt(rateNum, 2)} %</Text>
            </View>
            <View style={[st.rowBetween, { marginTop: 6 }]}>
              <Text style={st.muted}>Montant suggéré (analyse)</Text>
              <Text style={st.valueText}>{money(sim.suggested, 2)}</Text>
            </View>
          </View>

          <View style={st.card}>
            <View style={st.rowBetween}>
              <Text style={st.cardTitle}>Score de risque</Text>
              <Badge color={recColor}>{recLabel}</Badge>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 10 }}>
              <Text style={[st.scoreBig, { color: scoreColor }]}>{fmt(sim.score, 1)}</Text>
              <Text style={[st.muted, { marginBottom: 8, marginLeft: 6 }]}>/ 100 · risque {sim.level}</Text>
            </View>
            <View style={st.progress}>
              <View style={[st.progressFill, { width: sim.score + '%', backgroundColor: scoreColor }]} />
            </View>
            <View style={{ marginTop: 14 }}>
              {(sim.reasons || []).map((r, i) => (
                <Text key={i} style={st.muted}>
                  • {r}
                </Text>
              ))}
            </View>
          </View>
        </React.Fragment>
      ) : null}

      <Btn
        label="Enregistrer la demande de prêt"
        onPress={submit}
        disabled={!valid}
        loading={requesting}
      />
    </ScrollView>
  );
}

function AgentsScreen({ onScan }) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 20 }}>
      <Btn label="Lancer une identification faciale" icon="◎" onPress={onScan} />
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Modals                                                              */
/* ------------------------------------------------------------------ */

const SCAN_STEPS = ['Détection du visage', 'Contrôle de présence (liveness)', 'Comparaison des gabarits'];

function WebCameraModal() {
  const [visible, setVisible] = useState(false);
  const [run, setRun] = useState(0);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [countdown, setCountdown] = useState(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const capturedRef = useRef(false);

  useEffect(() => {
    webCameraOpen = setVisible;
    return () => {
      if (webCameraOpen === setVisible) webCameraOpen = null;
    };
  }, []);

  const stopStream = () => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (e) {}
      });
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch (e) {}
    }
  };

  const takeShot = () => {
    if (capturedRef.current) return;
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    capturedRef.current = true;
    try {
      // On plafonne la largeur à 1024 px et on compresse en JPEG : l’image
      // reste largement sous la limite de 2 Mo imposée par Face++.
      const maxSide = 1024;
      const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
      const width = Math.round(video.videoWidth * scale);
      const height = Math.round(video.videoHeight * scale);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      const base64 = dataUrl.split(',')[1] || '';
      stopStream();
      closeWebCamera({ uri: dataUrl, width, height, base64, mimeType: 'image/jpeg' });
    } catch (e) {
      capturedRef.current = false;
      setError(errorMessage(e));
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!visible) return undefined;
    let cancelled = false;
    const timers = [];

    capturedRef.current = false;
    setStatus('starting');
    setError(null);
    setCountdown(null);

    const sleep = (ms) =>
      new Promise((resolve) => {
        const id = setTimeout(resolve, ms);
        timers.push(id);
      });

    (async () => {
      try {
        const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
        if (!media || !media.getUserMedia) {
          throw new Error('Ce navigateur ne permet pas d’ouvrir la caméra. Utilisez Chrome, Edge ou Safari récent.');
        }
        let cameraTimer = null;
        let timedOut = false;
        const cameraStream = media.getUserMedia({
          audio: false,
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const stream = await Promise.race([
          cameraStream.then((s) => {
            if (!timedOut) return s;
            s.getTracks().forEach((track) => {
              try {
                track.stop();
              } catch (e) {}
            });
            throw new Error('Caméra expirée');
          }),
          new Promise((_, reject) => {
            cameraTimer = setTimeout(() => {
              timedOut = true;
              const timeoutError = new Error(
                'La caméra n’a pas répondu. Autorisez l’accès dans le navigateur puis réessayez.'
              );
              timeoutError.name = 'TimeoutError';
              reject(timeoutError);
            }, 15000);
            timers.push(cameraTimer);
          }),
        ]);
        if (cameraTimer) clearTimeout(cameraTimer);
        if (cancelled) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
            } catch (e) {}
          });
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;        if (!video) throw new Error('La caméra n’a pas pu démarrer.');
        video.srcObject = stream;
        try {
          await video.play();
        } catch (e) {}
        if (cancelled) return;
        setStatus('live');
        // La caméra reste ouverte au moins 15 secondes : le temps de bien
        // cadrer le visage avant la validation automatique.
        setCountdown(15);
        for (let n = 15; n >= 1; n -= 1) {
          if (cancelled) return;
          setCountdown(n);
          await sleep(1000);
        }
        if (cancelled) return;
        setCountdown(0);
        takeShot();
      } catch (e) {
        if (cancelled) return;
        const message =
          e && e.name === 'NotAllowedError'
            ? 'Autorisez l’accès à la caméra dans le navigateur pour continuer.'
            : e && e.name === 'NotFoundError'
              ? 'Aucune caméra détectée sur cet appareil.'
              : e && e.name === 'NotReadableError'
                ? 'La caméra est déjà utilisée par une autre application.'
                : errorMessage(e);
        setError(message);
        setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      stopStream();
    };
  }, [visible, run]);

  const cancel = () => {
    stopStream();
    closeWebCamera(null);
  };

  const progress = visible ? Math.min(1, (15 - (countdown == null ? 15 : countdown)) / 15) : 0;

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={cancel}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#03080C' }}>
        <View style={st.modalTop}>
          <View>
            <Text style={st.modalTitle}>Capture Face ID</Text>
            <Text style={st.modalSub}>Caméra en direct · capture automatique</Text>
          </View>
          <Pressable onPress={cancel} hitSlop={12}>
            <Text style={st.close}>✕</Text>
          </Pressable>
        </View>

        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18 }}>
          <View style={st.webcamFrame}>
            {Platform.OS === 'web'
              ? React.createElement('video', {
                  ref: videoRef,
                  autoPlay: true,
                  muted: true,
                  playsInline: true,
                  style: {
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    backgroundColor: '#000',
                    borderRadius: 24,
                  },
                })
              : null}

            {status === 'live' && countdown ? (
              <View style={st.webcamOverlay} pointerEvents="none">
                <Text style={st.webcamCountdown}>{countdown}</Text>
                <Text style={st.webcamCountLabel}>secondes</Text>
              </View>
            ) : null}

            {status === 'starting' ? (
              <View style={st.webcamOverlay}>
                <ActivityIndicator color={C.teal} />
                <Text style={[st.muted, { marginTop: 10 }]}>Ouverture de la caméra…</Text>
              </View>
            ) : null}

            {status === 'error' ? (
              <View style={st.webcamOverlay}>
                <Text style={[st.errorText, { textAlign: 'center', maxWidth: 320 }]}>{error}</Text>
              </View>
            ) : null}
          </View>

          <Text style={[st.muted, { textAlign: 'center', marginTop: 18, maxWidth: 360 }]}>
            {status === 'live'
              ? 'Placez votre visage au centre. La caméra reste ouverte 15 secondes, puis la photo est validée automatiquement.'
              : status === 'error'
                ? 'Vérifiez l’autorisation caméra puis réessayez.'
                : 'Préparation de la caméra…'}
          </Text>

          <View style={st.webcamProgressTrack}>
            <View style={[st.webcamProgressFill, { width: `${Math.round(progress * 100)}%` }]} />
          </View>

          <View style={{ flexDirection: 'row', marginTop: 22 }}>
            <View style={{ marginRight: 10 }}>
              <Btn kind="ghost" label="Annuler" onPress={cancel} small />
            </View>
            {status === 'error' ? (
              <Btn label="Réessayer" onPress={() => setRun((r) => r + 1)} small />
            ) : (
              <Btn
                label={status === 'live' ? `Validation dans ${countdown || 0} s` : 'Préparation…'}
                icon="◎"
                small
                disabled
              />
            )}
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function ScanModal({ visible, onClose, onIdentify, onContinue, onCreate, onDemo }) {
  const [phase, setPhase] = useState('camera');
  const [step, setStep] = useState(0);
  const [match, setMatch] = useState(null);
  const [error, setError] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    const timers = [];
    setPhase('camera');
    setStep(0);
    setMatch(null);
    setError(null);
    setPhoto(null);

    const wait = (ms) =>
      new Promise((resolve) => {
        const id = setTimeout(resolve, ms);
        timers.push(id);
      });

    (async () => {
      try {
        const asset = await captureFacePhoto();
        if (cancelled) return;
        if (!asset) {
          setPhase('camera');
          return;
        }
        setPhoto(asset);
        setPhase('scan');
        setStep(0);
        await wait(550);
        if (cancelled) return;
        setStep(1);
        await wait(600);
        if (cancelled) return;
        setStep(2);
        await wait(650);
        if (cancelled) return;
        setStep(3);
        const result = await onIdentify(asset);
        if (cancelled) return;
        if (result && result.ok) {
          setMatch(result);
          setPhase('result');
        } else {
          setError(result && result.message ? result.message : 'Aucune correspondance fiable.');
          setPhase(result && result.reason === 'empty' ? 'empty' : 'error');
        }
      } catch (e) {
        if (!cancelled) {
          setError(errorMessage(e));
          setPhase('camera');
        }
      }
    })();

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [visible, run]);

  const restart = () => setRun((r) => r + 1);

  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bgDeep }}>
        <View style={st.modalTop}>
          <View>
            <Text style={st.modalTitle}>Identification faciale</Text>
            <Text style={st.modalSub}>Caméra sécurisée · reconnaissance du visage</Text>
          </View>
          <Pressable onPress={onClose} hitSlop={12}>
            <Text style={st.close}>✕</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={{ padding: 20, alignItems: 'center', paddingBottom: 40 }}>
          <View style={st.scanStage}>
            {photo ? (
              <Image source={{ uri: photo.uri }} style={st.facePhoto} />
            ) : (
              <ScanRing size={210} done={phase === 'result'} />
            )}
          </View>

          {phase === 'camera' ? (
            <View style={[st.card, { width: '100%' }]}>
              <Text style={st.cardTitle}>{error ? 'Caméra indisponible' : 'Ouvrir la caméra'}</Text>
              <Text style={[st.muted, { marginTop: 6 }]}>
                {error || 'La caméra va s’ouvrir pour capturer le visage et lancer la reconnaissance.'}
              </Text>
              <View style={{ marginTop: 16 }}>
                <Btn label="Ouvrir la caméra" icon="◎" onPress={restart} small />
              </View>
            </View>
          ) : null}

          {phase === 'scan' ? (
            <View style={{ width: '100%', alignItems: 'center' }}>
              <Text style={st.scanTitle}>Reconnaissance en cours…</Text>
              <Text style={[st.muted, { textAlign: 'center', marginTop: 6, maxWidth: 320 }]}>
                La photo a été capturée. Vérification de l’identité en cours.
              </Text>
              <View style={{ width: '100%', marginTop: 22 }}>
                {SCAN_STEPS.map((s, i) => (
                  <View key={s} style={st.stepRow}>
                    <View style={[st.stepDot, step >= i && { backgroundColor: C.teal, borderColor: C.teal }]}>
                      <Text style={{ fontSize: 10, color: '#04231F', fontWeight: '900' }}>{step > i ? '✓' : ''}</Text>
                    </View>
                    <Text style={[st.stepText, step >= i && { color: C.text }]}>{s}</Text>
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {phase === 'result' && match ? (
            <View style={[st.card, { width: '100%' }]}>
              <Text style={st.eyebrow}>IDENTITÉ RECONNUE</Text>
              <Text style={st.scanScore}>{match.score} %</Text>
              <Text style={st.muted}>Seuil de confiance : 82 % · vérification enregistrée</Text>

              <View style={[st.rowBetween, { marginTop: 16 }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                  <View style={[st.avatar, { width: 44, height: 44, borderRadius: 14 }]}>
                    <Text style={st.avatarText}>{initials(match.member.name)}</Text>
                  </View>
                  <View style={{ marginLeft: 10, flex: 1 }}>
                    <Text style={st.memberName}>{match.member.name}</Text>
                    <Text style={st.memberMeta} numberOfLines={1}>
                      {match.member.city} · {match.member.phone}
                    </Text>
                  </View>
                </View>
                <Badge color={(RISK[match.member.risk] || RISK.normal).color}>{riskLabel(match.member.risk)}</Badge>
              </View>

              <View style={st.kycBox}>
                <Text style={st.kycTitle}>Vérification d’identité</Text>
                <Text style={st.muted}>
                  {(match.kyc && match.kyc.message) || 'Identité confirmée.'}{' '}
                  {(match.kyc && match.kyc.next_step) || ''}
                </Text>
              </View>

              <View style={{ flexDirection: 'row', marginTop: 16 }}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Btn kind="ghost" label="Recommencer" onPress={restart} small />
                </View>
                <View style={{ flex: 1 }}>
                  <Btn label="Continuer" onPress={() => onContinue(match)} small />
                </View>
              </View>
            </View>
          ) : null}

          {phase === 'empty' ? (
            <View style={[st.card, { width: '100%' }]}>
              <Text style={st.cardTitle}>Aucun visage enrôlé</Text>
              <Text style={[st.muted, { marginTop: 6 }]}>{error}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 16 }}>
                <View style={{ marginRight: 10, marginBottom: 8 }}>
                  <Btn label="Créer un membre" onPress={onCreate} small />
                </View>
                <View style={{ marginBottom: 8 }}>
                  <Btn label="Charger la démo" kind="ghost" onPress={onDemo} small />
                </View>
              </View>
            </View>
          ) : null}

          {phase === 'error' ? (
            <View style={[st.card, { width: '100%' }]}>
              <Text style={st.cardTitle}>Identification impossible</Text>
              <Text style={[st.errorText, { marginTop: 8 }]}>{error}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 16 }}>
                <View style={{ marginRight: 10, marginBottom: 8 }}>
                  <Btn label="Réessayer" onPress={restart} small />
                </View>
                <View style={{ marginBottom: 8 }}>
                  <Btn label="Créer un membre" kind="ghost" onPress={onCreate} small />
                </View>
              </View>
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function AddMemberModal({ visible, onClose, onCreate, submitting, mode }) {
  const self = mode === 'self';
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [business, setBusiness] = useState('');
  const [city, setCity] = useState('');
  const [risk, setRisk] = useState('normal');
  const [face, setFace] = useState(false);
  const [facePhoto, setFacePhoto] = useState(null);
  const [capturing, setCapturing] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!visible) {
      setName('');
      setPhone('');
      setBusiness('');
      setCity('');
      setRisk('normal');
      setFace(false);
      setFacePhoto(null);
      setCapturing(false);
      setError(null);
    }
  }, [visible]);

  const capture = async () => {
    if (capturing) return;
    setCapturing(true);
    setError(null);
    try {
      const asset = await captureFacePhoto();
      if (asset) {
        setFacePhoto(asset);
        setFace(true);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCapturing(false);
    }
  };

  const submit = async () => {
    if (!name.trim() || !phone.trim()) {
      setError('Renseignez au moins le nom complet et le téléphone.');
      return;
    }
    if (!face) {
      setError('La capture Face ID est obligatoire pour créer le membre.');
      return;
    }
    setError(null);
    try {
      await onCreate({
        name: name.trim(),
        phone: phone.trim(),
        business: business.trim() || 'Activité non renseignée',
        city: city.trim() || 'Ville non renseignée',
        risk,
        facePhoto,
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={st.modalTop}>
            <View>
              <Text style={st.modalTitle}>{self ? 'Créer mon profil' : 'Nouveau membre'}</Text>
              <Text style={st.modalSub}>
                {self ? 'Inscription · Face ID personnelle' : 'KYC · enrôlement biométrique'}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={12}>
              <Text style={st.close}>✕</Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
          >
            <Field label="Nom complet *" value={name} onChangeText={setName} placeholder="Ex. Aminata Diallo" />
            <Field
              label="Téléphone *"
              value={phone}
              onChangeText={setPhone}
              placeholder="+221 77 000 00 00"
              keyboardType="phone-pad"
            />
            <Field label="Activité" value={business} onChangeText={setBusiness} placeholder="Ex. Commerce de tissus" />
            <Field label="Ville" value={city} onChangeText={setCity} placeholder="Ex. Dakar" />

            {self ? (
              <Text style={[st.muted, { marginBottom: 12 }]}>
                Votre profil sera créé avec le statut « Normal ». L’équipe pourra l’ajuster ensuite.
              </Text>
            ) : (
              <React.Fragment>
                <Text style={st.label}>Profil de risque</Text>
                <View style={st.wrapRow}>
                  {Object.keys(RISK).map((key) => (
                    <Chip
                      key={key}
                      label={RISK[key].label}
                      active={risk === key}
                      onPress={() => setRisk(key)}
                      color={RISK[key].color}
                    />
                  ))}
                </View>
              </React.Fragment>
            )}

            <View style={st.captureBox}>
              {facePhoto ? (
                <Image source={{ uri: facePhoto.uri }} style={st.capturePhoto} />
              ) : (
                <ScanRing size={112} done={face} />
              )}
              <Text style={[st.captureTitle, { color: face ? C.green : C.text }]}>
                {face ? 'Face ID prête' : capturing ? 'Ouverture de la caméra…' : 'Capture faciale requise'}
              </Text>
              <Text style={[st.muted, { textAlign: 'center', marginTop: 4, marginBottom: 12 }]}>
                {face
                  ? 'Le visage est associé à ce profil pour la reconnaissance automatique.'
                  : self
                    ? 'La caméra s’ouvre pour capturer votre visage.'
                    : 'La caméra s’ouvre pour capturer le visage du membre.'}
              </Text>
              {!face ? (
                <Btn
                  kind="ghost"
                  small
                  label={capturing ? 'Ouverture…' : 'Capturer la Face ID'}
                  icon={capturing ? undefined : '◎'}
                  disabled={capturing}
                  onPress={capture}
                />
              ) : (
                <Badge color={C.green}>Face ID capturée</Badge>
              )}
            </View>

            {error ? (
              <View style={st.errorBox}>
                <Text style={st.errorText}>{error}</Text>
              </View>
            ) : null}

            <Btn
              label={self ? 'Créer mon profil + Face ID' : 'Créer le membre + Face ID'}
              onPress={submit}
              loading={submitting}
            />
            <Text style={[st.muted, { fontSize: 11, textAlign: 'center', marginTop: 12 }]}>
              {self
                ? 'Vos informations et votre Face ID sont enregistrées de façon sécurisée.'
                : 'Les données sont enregistrées de façon sécurisée.'}
            </Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function MemberSheet({ member, onClose, onDeposit, onCredit, onScan, onApprove, onRepay, onDelete, busy }) {
  if (!member) return null;
  const loans = member.loans || [];
  const active = loans.filter((l) => ['active', 'pending', 'approved'].includes(l.status)).length;

  return (
    <Modal visible={!!member} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' }} onPress={onClose} />
        <View style={st.sheet}>
          <View style={st.sheetHandle} />
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 28 }}>
            <View style={[st.rowBetween, { alignItems: 'flex-start' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                <View style={[st.avatar, { width: 52, height: 52, borderRadius: 18 }]}>
                  <Text style={[st.avatarText, { fontSize: 18 }]}>{initials(member.name)}</Text>
                </View>
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <Text style={st.memberName}>{member.name}</Text>
                  <Text style={st.memberMeta}>
                    {member.business} · {member.city}
                  </Text>
                  <Text style={[st.memberMeta, { marginTop: 2 }]}>{member.phone}</Text>
                </View>
              </View>
              <Pressable onPress={onClose} hitSlop={12}>
                <Text style={st.close}>✕</Text>
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', marginTop: 14 }}>
              <Badge color={(RISK[member.risk] || RISK.normal).color}>{riskLabel(member.risk)}</Badge>
              <View style={{ width: 8 }} />
              <Badge color={member.face ? C.teal : C.amber}>{member.face ? '◉ Face ID' : '○ Sans Face ID'}</Badge>
            </View>

            <View style={st.sheetStats}>
              <View style={st.sheetStat}>
                <Text style={st.sheetStatValue}>{money(member.savings)}</Text>
                <Text style={st.statLabel}>Épargne</Text>
              </View>
              <View style={st.sheetDivider} />
              <View style={st.sheetStat}>
                <Text style={st.sheetStatValue}>{active}</Text>
                <Text style={st.statLabel}>Prêts en cours</Text>
              </View>
              <View style={st.sheetDivider} />
              <View style={st.sheetStat}>
                <Text style={st.sheetStatValue}>{loans.filter((l) => l.status === 'repaid').length}</Text>
                <Text style={st.statLabel}>Remboursés</Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 6 }}>
              <View style={{ marginRight: 10, marginBottom: 8 }}>
                <Btn label="Déposer 50 $" onPress={() => onDeposit(member.id, 50)} small loading={busy} />
              </View>
              <View style={{ marginRight: 10, marginBottom: 8 }}>
                <Btn label="Simuler un prêt" kind="ghost" onPress={() => onCredit(member.id)} small />
              </View>
              <View style={{ marginBottom: 8 }}>
                <Btn label="Scanner" kind="ghost" icon="◎" onPress={onScan} small />
              </View>
            </View>

            <Text style={[st.cardTitle, { marginTop: 14 }]}>Prêts</Text>
            {loans.length === 0 ? (
              <Text style={[st.muted, { marginTop: 4 }]}>Aucun prêt pour ce membre.</Text>
            ) : (
              loans.map((l) => (
                <View key={l.id} style={st.listRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={st.valueText}>{money(l.amount)}</Text>
                    <Text style={st.listSub}>
                      {l.duration} mois · mensualité {money(l.monthly, 2)} · total {money(l.total, 2)}
                    </Text>
                    {l.status === 'pending' ? (
                      <View style={{ marginTop: 7 }}>
                        <Btn label="Approuver" small onPress={() => onApprove(l.id)} loading={busy} />
                      </View>
                    ) : null}
                    {(l.status === 'active' || l.status === 'approved') ? (
                      <View style={{ marginTop: 7 }}>
                        <Btn
                          label={'Rembourser ' + money(l.total, 2)}
                          kind="ghost"
                          small
                          onPress={() => onRepay(l)}
                          loading={busy}
                        />
                      </View>
                    ) : null}
                  </View>
                  <Badge color={LOAN_TONE[l.status] || C.muted}>{l.status}</Badge>
                </View>
              ))
            )}

            <Text style={[st.cardTitle, { marginTop: 14 }]}>Historique</Text>
            {(member.tx || []).length === 0 ? (
              <Text style={[st.muted, { marginTop: 4 }]}>Aucune transaction.</Text>
            ) : (
              member.tx.slice(0, 8).map((t) => (
                <View key={t.id} style={st.txRow}>
                  <View style={[st.actDot, { backgroundColor: toneColor(t.tone) }]} />
                  <Text style={st.actText} numberOfLines={2}>
                    {t.label}
                  </Text>
                  <Text style={st.actWhen}>{t.when}</Text>
                </View>
              ))
            )}

            <Pressable
              onPress={() => onDelete(member)}
              disabled={busy}
              style={({ pressed }) => [
                st.deleteBtn,
                busy && { opacity: 0.45 },
                pressed && !busy && { opacity: 0.7 },
              ]}
            >
              <Text style={st.deleteText}>Supprimer ce membre</Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

export default function App() {
  const [tab, setTab] = useState('home');
  const apiBase = DEFAULT_API;
  const [refreshing, setRefreshing] = useState(false);
  const [faceAuth, setFaceAuth] = useState({ provider: 'local', ready: true, mode: 'simulation' });
  const [members, setMembers] = useState([]);
  const [dash, setDash] = useState(null);
  const [activity, setActivity] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState('operator');
  const [sheetId, setSheetId] = useState(null);
  const [toast, setToast] = useState(null);
  const [scans, setScans] = useState(0);
  const [lastScan, setLastScan] = useState(null);
  const [lastCredit, setLastCredit] = useState(null);
  const [lastOps, setLastOps] = useState(null);
  const [credit, setCredit] = useState({ sim: null, agent: null, loading: false, error: null, memberId: null });
  const [submitting, setSubmitting] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const simReq = useRef(0);

  const focusMember = members.find((m) => m.id === selectedId) || members[0] || null;
  const sheetMember = members.find((m) => m.id === sheetId) || null;

  const notify = (text, tone = 'teal') => setToast({ text, tone });

  const openAdd = () => {
    setAddMode('operator');
    setAddOpen(true);
  };

  const openSelfRegister = () => {
    setAddMode('self');
    setAddOpen(true);
  };

  const refreshAll = async (base, quiet) => {
    setRefreshing(true);
    try {
      const res = await apiRequest(base, '/api/dashboard');
      const list = (res.members || []).map(mapMember);
      setMembers(list);
      setDash(res.data || null);
      setScans(Number((res.data && res.data.face_scans) || 0));
      setActivity(((res.data && res.data.recent_transactions) || []).map(mapActivity));
      setSelectedId((prev) => (prev && list.some((m) => m.id === prev) ? prev : list.length ? list[0].id : null));
      return list;
    } catch (e) {
      if (!quiet) notify(errorMessage(e), 'red');
      return null;
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    refreshAll(DEFAULT_API, true);
    apiRequest(DEFAULT_API, '/api/health')
      .then((health) => {
        if (health && health.face_auth) setFaceAuth(health.face_auth);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const handleCreate = async (data) => {
    setSubmitting(true);
    try {
      const created = await apiRequest(apiBase, '/api/members', {
        method: 'POST',
        body: {
          full_name: data.name,
          phone: data.phone,
          national_id: '',
          business: data.business,
          city: data.city,
          risk_profile: data.risk,
        },
      });
      const id = created.data.member.id;
      await apiRequest(apiBase, '/api/face/enroll', {
        method: 'POST',
        body: {
          member_id: id,
          descriptor: makeDescriptor(),
          ...faceCapturePayload(data.facePhoto),
        },
      });
      await refreshAll(apiBase, true);
      setSelectedId(id);
      setAddOpen(false);
      setSheetId(id);
      notify(addMode === 'self' ? 'Votre profil a été créé avec votre Face ID' : 'Membre créé et Face ID enrôlée', 'teal');
    } catch (e) {
      const msg = errorMessage(e);
      notify('Erreur création : ' + msg, 'red');
      throw e;
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    if (members.length > 0) {
      setTab('members');
      return;
    }
    if (faceAuth && faceAuth.mode === 'real') {
      notify('Profils démo désactivés avec l’authentification faciale réelle.', 'amber');
      return;
    }
    setSeeding(true);
    try {
      for (let i = 0; i < DEMO_PROFILES.length; i += 1) {
        const p = DEMO_PROFILES[i];
        const created = await apiRequest(apiBase, '/api/members', {
          method: 'POST',
          body: {
            full_name: p.full_name,
            phone: p.phone,
            national_id: '',
            business: p.business,
            city: p.city,
            risk_profile: p.risk_profile,
          },
        });
        const id = created.data.member.id;
        await apiRequest(apiBase, '/api/face/enroll', {
          method: 'POST',
          body: { member_id: id, descriptor: makeDescriptor(), quality: 0.9, liveness_ok: true },
        });
        if (p.savings) {
          await apiRequest(apiBase, '/api/transactions/deposit', {
            method: 'POST',
            body: { member_id: id, amount: p.savings, note: 'Profils démo mobile' },
          });
        }
        if (p.loan) {
          const requested = await apiRequest(apiBase, '/api/loans/request', {
            method: 'POST',
            body: {
              member_id: id,
              amount: p.loan.amount,
              duration_months: p.loan.months,
              reason: 'Demande démo mobile',
            },
          });
          const loanId = requested.data.request.loan_id;
          if (p.loan.approve) {
            await apiRequest(apiBase, '/api/loans/' + loanId + '/approve', {
              method: 'POST',
              body: { approve: true, operator: 'mobile_demo' },
            });
            if (p.loan.repay) {
              const total = loanTotal(requested.data.request.simulation, p.loan.amount, p.loan.months);
              await apiRequest(apiBase, '/api/loans/' + loanId + '/repay', {
                method: 'POST',
                body: { amount: total },
              });
            }
          }
        }
      }
      await refreshAll(apiBase, true);
      setScanOpen(false);
      setTab('home');
      notify('3 profils démo créés', 'blue');
    } catch (e) {
      await refreshAll(apiBase, true);
      notify('Erreur chargement démo : ' + errorMessage(e), 'red');
    } finally {
      setSeeding(false);
    }
  };

  const handleIdentify = async (asset) => {
    const res = await apiRequest(apiBase, '/api/face/identify', {
      method: 'POST',
      body: {
        simulate: true,
        descriptor: makeDescriptor(),
        ...faceCapturePayload(asset),
      },
    });
    const face = res.data.face || {};
    const kyc = (res.data.agents && res.data.agents.kyc) || null;
    if (!face.match || !res.data.member) {
      return {
        ok: false,
        reason: face.best ? 'low' : 'empty',
        message: (kyc && kyc.message) || 'Aucun visage enrôlé.',
        kyc,
      };
    }
    const member = mapMember(res.data.member);
    member.face = true;
    return {
      ok: true,
      member,
      score: Math.round(((face.best && face.best.score) || 0) * 100),
      kyc,
    };
  };

  const handleContinue = async (match) => {
    setSelectedId(match.member.id);
    setScans((s) => s + 1);
    setLastScan({ memberId: match.member.id, score: match.score, kyc: match.kyc, at: clock() });
    setScanOpen(false);
    setTab('home');
    notify('Identité confirmée', 'teal');
    await refreshAll(apiBase, true);
  };

  const handleDeposit = async (id, amount) => {
    setActionBusy(true);
    try {
      const res = await apiRequest(apiBase, '/api/transactions/deposit', {
        method: 'POST',
        body: { member_id: id, amount, note: 'Dépôt depuis mobile FaceKredi' },
      });
      setLastOps((res.agents && res.agents.ops) || null);
      await refreshAll(apiBase, true);
      notify('Dépôt enregistré · solde ' + money(res.data.savings_balance), 'green');
    } catch (e) {
      notify('Erreur dépôt : ' + errorMessage(e), 'red');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSimulate = async (id, amount, months) => {
    const reqId = ++simReq.current;
    if (!id) {
      setCredit({ sim: null, agent: null, loading: false, error: null, memberId: null });
      return;
    }
    setCredit({ sim: null, agent: null, loading: true, error: null, memberId: id, amount, months });
    try {
      const res = await apiRequest(apiBase, '/api/loans/simulate', {
        method: 'POST',
        body: { member_id: id, amount, duration_months: months },
      });
      if (reqId !== simReq.current) return;
      setCredit({
        sim: mapSim(res.data && res.data.simulation),
        agent: (res.agents && res.agents.credit) || null,
        loading: false,
        error: null,
        memberId: id,
        amount,
        months,
      });
    } catch (e) {
      if (reqId !== simReq.current) return;
      setCredit({
        sim: null,
        agent: null,
        loading: false,
        error: errorMessage(e),
        memberId: id,
        amount,
        months,
      });
    }
  };

  const retrySimulation = () => {
    if (focusMember) handleSimulate(focusMember.id, credit.amount || 150, credit.months || 3);
  };

  const handleRequest = async (member, terms) => {
    const amount = terms.amount;
    const months = terms.months;
    setActionBusy(true);
    try {
      const res = await apiRequest(apiBase, '/api/loans/request', {
        method: 'POST',
        body: {
          member_id: member.id,
          amount,
          duration_months: months,
          interest_rate: terms.rate,
          total_due: terms.total,
          reason: 'Demande via application mobile FaceKredi',
        },
      });
      setLastCredit({
        sim: mapSim(res.data.request.simulation),
        agent: (res.agents && res.agents.credit) || null,
        memberId: member.id,
        amount,
        months,
        loading: false,
        error: null,
      });
      setLastOps((res.agents && res.agents.ops) || null);
      await refreshAll(apiBase, true);
      notify('Demande de prêt #' + res.data.request.loan_id + ' créée (en attente)', 'amber');
    } catch (e) {
      notify('Erreur demande : ' + errorMessage(e), 'red');
    } finally {
      setActionBusy(false);
    }
  };

  const handleApprove = async (loanId) => {
    setActionBusy(true);
    try {
      const res = await apiRequest(apiBase, '/api/loans/' + loanId + '/approve', {
        method: 'POST',
        body: { approve: true, operator: 'operateur_mobile' },
      });
      setLastOps((res.agents && res.agents.ops) || null);
      await refreshAll(apiBase, true);
      notify('Prêt #' + loanId + ' approuvé', 'teal');
    } catch (e) {
      notify('Erreur approbation : ' + errorMessage(e), 'red');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRepay = async (loan) => {
    setActionBusy(true);
    try {
      const amount = loanTotal(loan, loan.amount, loan.duration);
      const res = await apiRequest(apiBase, '/api/loans/' + loan.id + '/repay', {
        method: 'POST',
        body: { amount },
      });
      setLastOps((res.agents && res.agents.ops) || null);
      await refreshAll(apiBase, true);
      notify('Remboursement de ' + money(amount) + ' enregistré', 'green');
    } catch (e) {
      notify('Erreur remboursement : ' + errorMessage(e), 'red');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDelete = async (member) => {
    const ok = await confirmAction(
      'Supprimer ce membre ?',
      member.name + ' et toutes ses données (épargne, prêts, historique, Face ID) seront définitivement supprimés.'
    );
    if (!ok) return;
    setActionBusy(true);
    try {
      await apiRequest(apiBase, '/api/members/' + member.id, { method: 'DELETE' });
      setSheetId(null);
      setSelectedId((prev) => (prev === member.id ? null : prev));
      await refreshAll(apiBase, true);
      notify('Membre supprimé', 'amber');
    } catch (e) {
      notify('Erreur suppression : ' + errorMessage(e), 'red');
    } finally {
      setActionBusy(false);
    }
  };

  const openCredit = (id) => {
    setSelectedId(id);
    setSheetId(null);
    setTab('credit');
  };

  const openScanFromSheet = () => {
    setSheetId(null);
    setScanOpen(true);
  };

  return (
    <SafeAreaView style={st.safe}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <View pointerEvents="none" style={st.orbA} />
      <View pointerEvents="none" style={st.orbB} />

      <Header onScan={() => setScanOpen(true)} />

      {tab === 'home' ? (
        <HomeScreen
          members={members}
          activity={activity}
          scans={scans}
          dash={dash}
          onScan={() => setScanOpen(true)}
          onAdd={openAdd}
          onSelfRegister={openSelfRegister}
          onDemo={handleDemo}
          onTab={setTab}
          seeding={seeding}
        />
      ) : null}

      {tab === 'members' ? (
        <MembersScreen
          members={members}
          onAdd={openAdd}
          onSelfRegister={openSelfRegister}
          onScan={() => setScanOpen(true)}
          onOpen={(m) => setSheetId(m.id)}
          onDemo={handleDemo}
          seeding={seeding}
        />
      ) : null}

      {tab === 'credit' ? (
        <CreditScreen
          members={members}
          selectedId={selectedId}
          onSelect={setSelectedId}
          simulation={credit.sim}
          loading={credit.loading}
          error={credit.error}
          requesting={actionBusy}
          onSimulate={handleSimulate}
          onRetry={retrySimulation}
          onRequest={handleRequest}
          onAdd={openAdd}
          onSelfRegister={openSelfRegister}
        />
      ) : null}

      {tab === 'agents' ? <AgentsScreen onScan={() => setScanOpen(true)} /> : null}

      <TabBar tab={tab} onChange={setTab} />

      <ScanModal
        visible={scanOpen}
        onClose={() => {
          cancelWebCamera();
          setScanOpen(false);
        }}
        onIdentify={handleIdentify}
        onContinue={handleContinue}
        onCreate={() => {
          setScanOpen(false);
          openAdd();
        }}
        onDemo={handleDemo}
      />

      <AddMemberModal
        visible={addOpen}
        mode={addMode}
        onClose={() => {
          cancelWebCamera();
          setAddOpen(false);
        }}
        onCreate={handleCreate}
        submitting={submitting}
      />

      <MemberSheet
        member={sheetMember}
        onClose={() => setSheetId(null)}
        onDeposit={handleDeposit}
        onCredit={openCredit}
        onScan={openScanFromSheet}
        onApprove={handleApprove}
        onRepay={handleRepay}
        onDelete={handleDelete}
        busy={actionBusy}
      />

      <WebCameraModal />

      {toast ? (
        <View
          pointerEvents="none"
          style={[
            st.toast,
            {
              borderColor: toneColor(toast.tone) + '66',
              backgroundColor: toast.tone === 'red' ? '#3A1420' : '#12313A',
            },
          ]}
        >
          <Text style={[st.toastText, { color: toneColor(toast.tone) }]}>{toast.text}</Text>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const st = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: C.bg,
  },
  orbA: {
    position: 'absolute',
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundColor: 'rgba(46,230,197,0.08)',
    top: -150,
    right: -120,
  },
  orbB: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: 'rgba(91,140,255,0.07)',
    bottom: 40,
    left: -160,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  logo: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: C.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    color: '#04231F',
    fontWeight: '900',
    fontSize: 16,
    letterSpacing: 0.5,
  },
  brand: {
    color: C.text,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  brandSub: {
    color: C.muted,
    fontSize: 10.5,
    marginTop: 1,
  },
  scanBtn: {
    borderWidth: 1,
    borderColor: 'rgba(46,230,197,0.35)',
    backgroundColor: 'rgba(46,230,197,0.08)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  scroll: {
    padding: 20,
    paddingTop: 8,
    paddingBottom: 130,
  },
  hero: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(46,230,197,0.22)',
    backgroundColor: C.panel,
    padding: 20,
    overflow: 'hidden',
  },
  heroGlow: {
    position: 'absolute',
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(46,230,197,0.10)',
    top: -90,
    right: -40,
  },
  eyebrow: {
    color: C.teal,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  heroTitle: {
    color: C.text,
    fontSize: 25,
    lineHeight: 31,
    fontWeight: '800',
    marginTop: 10,
  },
  heroLead: {
    color: C.muted,
    fontSize: 12.5,
    lineHeight: 19,
    marginTop: 10,
  },
  heroFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: C.green,
    marginRight: 7,
  },
  heroFootText: {
    color: C.muted,
    fontSize: 10.5,
    flex: 1,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  statTile: {
    width: '48.5%',
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 18,
    padding: 15,
    marginBottom: 10,
  },
  statValue: {
    fontSize: 19,
    fontWeight: '800',
  },
  statLabel: {
    color: C.muted,
    fontSize: 10.5,
    marginTop: 4,
  },
  card: {
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 22,
    padding: 18,
    marginBottom: 12,
  },
  cardTitle: {
    color: C.text,
    fontSize: 14.5,
    fontWeight: '800',
  },
  muted: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  link: {
    color: C.teal,
    fontSize: 11.5,
    fontWeight: '700',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  actDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    marginRight: 10,
  },
  actText: {
    flex: 1,
    color: '#C9DAE8',
    fontSize: 11.5,
    lineHeight: 16,
  },
  actWhen: {
    color: C.dim,
    fontSize: 10,
    marginLeft: 10,
  },
  flowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  flowNum: {
    color: C.teal,
    fontSize: 10,
    fontWeight: '800',
    width: 30,
  },
  flowText: {
    flex: 1,
    color: C.muted,
    fontSize: 11.5,
    lineHeight: 17,
  },
  btn: {
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPrimary: {
    backgroundColor: C.teal,
  },
  btnGhost: {
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: 'rgba(255,255,255,0.03)',
  },
  btnSmall: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
  },
  btnText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  deleteBtn: {
    marginTop: 26,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,122,138,0.35)',
    backgroundColor: 'rgba(255,122,138,0.08)',
    alignItems: 'center',
  },
  deleteText: {
    color: C.red,
    fontSize: 12.5,
    fontWeight: '800',
  },
  badge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 4,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  chip: {
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
    marginRight: 8,
    marginBottom: 8,
  },
  chipText: {
    color: C.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  field: {
    marginBottom: 13,
  },
  label: {
    color: C.muted,
    fontSize: 10.5,
    fontWeight: '700',
    marginBottom: 6,
    letterSpacing: 0.4,
  },
  input: {
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: C.text,
    fontSize: 13,
  },
  screenTitle: {
    color: C.text,
    fontSize: 22,
    fontWeight: '800',
  },
  screenHint: {
    color: C.muted,
    fontSize: 10.5,
    marginTop: 3,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: 'rgba(46,230,197,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(46,230,197,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: {
    color: C.teal,
    fontSize: 14,
    fontWeight: '900',
  },
  memberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 19,
    padding: 14,
    marginBottom: 10,
  },
  memberName: {
    color: C.text,
    fontSize: 14,
    fontWeight: '800',
    flex: 1,
    marginRight: 8,
  },
  memberMeta: {
    color: C.muted,
    fontSize: 10.5,
    marginTop: 2,
  },
  memberSavings: {
    color: C.teal,
    fontSize: 13,
    fontWeight: '800',
  },
  scanBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(46,230,197,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(46,230,197,0.25)',
    borderRadius: 18,
    padding: 14,
    marginBottom: 14,
  },
  scanBannerIcon: {
    color: C.teal,
    fontSize: 24,
    marginRight: 12,
  },
  scanBannerTitle: {
    color: C.text,
    fontSize: 12,
    fontWeight: '800',
  },
  scanBannerSub: {
    color: C.muted,
    fontSize: 10,
    marginTop: 2,
  },
  selectorLabel: {
    color: C.muted,
    fontSize: 10.5,
    fontWeight: '700',
    marginBottom: 8,
    letterSpacing: 0.4,
  },
  bigAmount: {
    color: C.teal,
    fontSize: 34,
    fontWeight: '900',
    marginTop: 2,
  },
  valueText: {
    color: C.text,
    fontSize: 12,
    fontWeight: '700',
  },
  scoreBig: {
    fontSize: 36,
    fontWeight: '900',
  },
  progress: {
    height: 7,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
    overflow: 'hidden',
    marginTop: 12,
  },
  progressFill: {
    height: 7,
    borderRadius: 4,
  },
  agentTitle: {
    color: C.text,
    fontSize: 14,
    fontWeight: '800',
  },
  agentBody: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  modalTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  modalTitle: {
    color: C.text,
    fontSize: 18,
    fontWeight: '800',
  },
  modalSub: {
    color: C.muted,
    fontSize: 10,
    marginTop: 2,
  },
  close: {
    color: C.muted,
    fontSize: 18,
    padding: 4,
  },
  scanStage: {
    width: '100%',
    alignItems: 'center',
    paddingVertical: 26,
  },
  facePhoto: {
    width: 210,
    height: 210,
    borderRadius: 105,
    borderWidth: 2,
    borderColor: C.teal,
    backgroundColor: C.card,
  },
  capturePhoto: {
    width: 112,
    height: 112,
    borderRadius: 56,
    borderWidth: 2,
    borderColor: C.teal,
    backgroundColor: C.card,
  },
  webcamFrame: {
    width: '100%',
    maxWidth: 640,
    aspectRatio: 4 / 3,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: '#000',
    borderWidth: 1,
    borderColor: 'rgba(46,230,197,0.35)',
  },
  webcamOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(3,8,12,0.55)',
  },
  webcamCountdown: {
    fontSize: 76,
    fontWeight: '900',
    color: C.teal,
  },
  webcamCountLabel: {
    color: C.text,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  webcamProgressTrack: {
    width: '100%',
    maxWidth: 640,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.12)',
    marginTop: 16,
    overflow: 'hidden',
  },
  webcamProgressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: C.teal,
  },
  scanTitle: {
    color: C.text,
    fontSize: 17,
    fontWeight: '800',
    marginTop: 4,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  stepDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  stepText: {
    color: C.dim,
    fontSize: 12,
  },
  scanScore: {
    color: C.teal,
    fontSize: 46,
    fontWeight: '900',
    marginTop: 6,
  },
  kycBox: {
    marginTop: 16,
    backgroundColor: 'rgba(46,230,197,0.07)',
    borderWidth: 1,
    borderColor: 'rgba(46,230,197,0.2)',
    borderRadius: 14,
    padding: 13,
  },
  kycTitle: {
    color: C.teal,
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginBottom: 5,
  },
  captureBox: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.03)',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 20,
    padding: 16,
    marginTop: 8,
    marginBottom: 16,
  },
  captureTitle: {
    fontSize: 13,
    fontWeight: '800',
    marginTop: 8,
  },
  errorBox: {
    backgroundColor: 'rgba(255,122,138,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,122,138,0.3)',
    borderRadius: 12,
    padding: 11,
    marginBottom: 12,
  },
  errorText: {
    color: C.red,
    fontSize: 11,
  },
  sheet: {
    backgroundColor: '#0A1924',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: '86%',
  },
  sheetHandle: {
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetStats: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.04)',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 16,
    paddingVertical: 13,
    marginTop: 14,
  },
  sheetStat: {
    flex: 1,
    alignItems: 'center',
  },
  sheetStatValue: {
    color: C.text,
    fontSize: 15,
    fontWeight: '800',
  },
  sheetDivider: {
    width: 1,
    height: 26,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.06)',
  },
  listSub: {
    color: C.muted,
    fontSize: 10,
    marginTop: 2,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  tabBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    backgroundColor: '#08131C',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    paddingHorizontal: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
  },
  tabIcon: {
    fontSize: 19,
  },
  tabLabel: {
    fontSize: 9.5,
    fontWeight: '700',
    marginTop: 3,
  },
  tabDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.teal,
    marginTop: 4,
  },
  toast: {
    position: 'absolute',
    top: 64,
    left: 24,
    right: 24,
    backgroundColor: '#12313A',
    borderWidth: 1,
    borderColor: 'rgba(46,230,197,0.4)',
    borderRadius: 14,
    paddingVertical: 11,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  toastText: {
    color: C.teal,
    fontSize: 11.5,
    fontWeight: '700',
    textAlign: 'center',
  },
});
