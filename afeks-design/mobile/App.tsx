// AFEKS Design — Android va iPhone ilovasi (React Native + Expo).
// Sayt (https://afekis.github.io/afeks-design/) ilova ichida ochiladi; ustiga mobil imkoniyatlar qo'shiladi:
// mikrofon/kamera ruxsati, fayl yuklash, yaratilgan rasm/video/hujjatni telefonga saqlash yoki ulashish,
// Android "Orqaga" tugmasi, internet yo'qligida ekran, tashqi havolalarni brauzerda ochish.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, BackHandler, Linking, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { WebView as RNWebView, type WebViewMessageEvent, type WebViewNavigation, type WebViewProps } from "react-native-webview";
import * as SplashScreen from "expo-splash-screen";
import * as FS from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as Network from "expo-network";
import Constants from "expo-constants";

SplashScreen.preventAutoHideAsync().catch(() => {});

// react-native-webview tiplari `P = undefined` sababli TS 6 da `never` bo'lib qoladi — aniq tip bilan o'raymiz
type WebViewHandle = { goBack: () => void; reload: () => void; injectJavaScript: (js: string) => void };
const WebView = RNWebView as unknown as React.ComponentType<WebViewProps & { ref?: React.Ref<WebViewHandle> }>;

const SITE: string = (Constants.expoConfig?.extra as { siteUrl?: string } | undefined)?.siteUrl ?? "https://afekis.github.io/afeks-design/";
const APP_VERSION = Constants.expoConfig?.version ?? "1.0.0";
const BG = "#0B0F0D";
const ACCENT = "#2BD563";
// Ilova ichida ochiladigan domenlar (qolganlari tizim brauzerida ochiladi)
const INTERNAL = [/^https:\/\/afekis\.github\.io\//, /^https:\/\/[a-z0-9]+\.supabase\.co\//, /^about:blank/, /^blob:/, /^data:/];

// Sahifaga yuklanadigan skript: ilova ekanini bildiradi va yuklab olish tugmalarini ushlab, faylni ilovaga uzatadi.
const BRIDGE = `
(function () {
  if (window.__afeksApp) return; window.__afeksApp = true;
  window.AFEKS_APP = { platform: ${JSON.stringify(Platform.OS)}, version: ${JSON.stringify(APP_VERSION)} };
  document.documentElement.classList.add("in-app");
  const post = (m) => window.ReactNativeWebView.postMessage(JSON.stringify(m));
  const toB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(blob); });
  async function save(href, name) {
    try {
      if (/^(blob:|data:)/.test(href)) {
        const blob = await (await fetch(href)).blob();
        if (blob.size > 150 * 1024 * 1024) { post({ t: "toast", text: "Fayl juda katta (150 MB dan ortiq)." }); return; }
        post({ t: "file", name: name, mime: blob.type || "application/octet-stream", b64: await toB64(blob) });
      } else {
        post({ t: "url", url: new URL(href, location.href).href, name: name });
      }
    } catch (e) { post({ t: "toast", text: "Faylni saqlab bo'lmadi: " + e.message }); }
  }
  document.addEventListener("click", function (e) {
    const a = e.target && e.target.closest ? e.target.closest("a[download], a[href^='blob:']") : null;
    if (!a) return;
    e.preventDefault(); e.stopPropagation();
    save(a.href, a.getAttribute("download") || "afeks-fayl");
  }, true);
  // Skript orqali yaratilib bosiladigan yashirin <a download> lar uchun
  const origClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute("download") || /^blob:/.test(this.href)) { save(this.href, this.getAttribute("download") || "afeks-fayl"); return; }
    return origClick.call(this);
  };
  window.print = function () { post({ t: "toast", text: "Chop etish ilovada yo'q — PDF/Word yuklab olish tugmasidan foydalaning." }); };
})();
true;`;

const safeName = (n: string) => (n || "afeks-fayl").replace(/[^\p{L}\p{N}._ -]+/gu, "_").slice(0, 80);

export default function App() {
  return <SafeAreaProvider><Main /></SafeAreaProvider>;
}

function Main() {
  const web = useRef<WebViewHandle>(null);
  const [canBack, setCanBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const say = useCallback((t: string) => { setToast(t); setTimeout(() => setToast(null), 3500); }, []);

  useEffect(() => {
    Network.getNetworkStateAsync().then((s) => setOffline(s.isConnected === false)).catch(() => {});
    const sub = Network.addNetworkStateListener((s) => setOffline(s.isConnected === false));
    return () => sub.remove();
  }, []);

  // Android: "Orqaga" tugmasi sayt ichida orqaga qaytadi
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const h = BackHandler.addEventListener("hardwareBackPress", () => {
      if (canBack) { web.current?.goBack(); return true; }
      return false;
    });
    return () => h.remove();
  }, [canBack]);

  const share = async (uri: string, mime?: string) => {
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: mime, dialogTitle: "Saqlash yoki ulashish" });
    else say("Fayl saqlandi: " + uri);
  };

  const onMessage = async (e: WebViewMessageEvent) => {
    let m: any;
    try { m = JSON.parse(e.nativeEvent.data); } catch { return; }
    try {
      if (m.t === "toast") say(String(m.text));
      else if (m.t === "file") {
        const uri = `${FS.cacheDirectory}${Date.now()}-${safeName(m.name)}`;
        await FS.writeAsStringAsync(uri, m.b64, { encoding: FS.EncodingType.Base64 });
        await share(uri, m.mime);
      } else if (m.t === "url") {
        const name = safeName(m.name || m.url.split("/").pop()?.split("?")[0] || "afeks-fayl");
        say("Yuklab olinmoqda…");
        const r = await FS.downloadAsync(m.url, `${FS.cacheDirectory}${Date.now()}-${name}`);
        await share(r.uri, r.headers?.["Content-Type"] ?? r.headers?.["content-type"]);
      }
    } catch (err: any) { say("Saqlanmadi: " + (err?.message ?? "xato")); }
  };

  // Ichki sahifalar ilovada, tashqi havolalar (to'lov, Telegram, manbalar) — tizim brauzerida
  const onShouldStart = (req: { url: string }) => {
    if (INTERNAL.some((r) => r.test(req.url))) return true;
    if (/^(tel:|mailto:|tg:|https?:)/.test(req.url)) { Linking.openURL(req.url).catch(() => {}); return false; }
    return false;
  };

  const onNav = (n: WebViewNavigation) => setCanBack(n.canGoBack);

  if (offline) {
    return (
      <SafeAreaView style={s.center}>
        <StatusBar style="light" />
        <Text style={s.big}>Internet yo‘q</Text>
        <Text style={s.muted}>AFEKS Design ishlashi uchun internet kerak. Ulanishni tekshirib, qayta urinib ko‘ring.</Text>
        <Pressable style={s.btn} onPress={() => Network.getNetworkStateAsync().then((st) => setOffline(st.isConnected === false))}><Text style={s.btnT}>Qayta urinish</Text></Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.root}>
      <StatusBar style="light" />
      <WebView
        ref={web}
        source={{ uri: SITE }}
        style={s.root}
        applicationNameForUserAgent={`AFEKSApp/${APP_VERSION} (${Platform.OS})`}
        injectedJavaScriptBeforeContentLoaded={BRIDGE}
        onMessage={onMessage}
        onShouldStartLoadWithRequest={onShouldStart}
        onNavigationStateChange={onNav}
        onLoadEnd={() => { setLoading(false); SplashScreen.hideAsync().catch(() => {}); }}
        onError={(e) => { setFailed(e.nativeEvent.description || "Sahifa ochilmadi"); SplashScreen.hideAsync().catch(() => {}); }}
        onHttpError={(e) => { if (e.nativeEvent.statusCode >= 500) setFailed(`Server xatosi (${e.nativeEvent.statusCode})`); }}
        onFileDownload={({ nativeEvent }) => Linking.openURL(nativeEvent.downloadUrl).catch(() => {})}
        onRenderProcessGone={() => web.current?.reload()}
        onContentProcessDidTerminate={() => web.current?.reload()}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        thirdPartyCookiesEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        allowsFullscreenVideo
        allowFileAccess
        mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
        allowsBackForwardNavigationGestures
        pullToRefreshEnabled
        setSupportMultipleWindows={false}
        overScrollMode="never"
        textZoom={100}
        decelerationRate="normal"
        originWhitelist={["https://*", "blob:*", "data:*", "about:*"]}
      />
      {loading && !failed ? <View style={s.loader} pointerEvents="none"><ActivityIndicator size="large" color={ACCENT} /></View> : null}
      {failed ? (
        <View style={[s.center, StyleSheet.absoluteFill]}>
          <Text style={s.big}>Sahifa ochilmadi</Text>
          <Text style={s.muted}>{failed}</Text>
          <Pressable style={s.btn} onPress={() => { setFailed(null); setLoading(true); web.current?.reload(); }}><Text style={s.btnT}>Qayta yuklash</Text></Pressable>
        </View>
      ) : null}
      {toast ? <View style={s.toast} pointerEvents="none"><Text style={s.toastT}>{toast}</Text></View> : null}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },
  center: { flex: 1, backgroundColor: BG, alignItems: "center", justifyContent: "center", padding: 28, gap: 14 },
  big: { color: "#EEF4F0", fontSize: 22, fontWeight: "800" },
  muted: { color: "#A7B3AD", fontSize: 15, textAlign: "center", lineHeight: 22 },
  btn: { backgroundColor: ACCENT, paddingHorizontal: 22, paddingVertical: 12, borderRadius: 999, marginTop: 6 },
  btnT: { color: "#04120A", fontWeight: "800", fontSize: 15 },
  loader: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", backgroundColor: BG },
  toast: { position: "absolute", left: 20, right: 20, bottom: 36, backgroundColor: "#1B2420EE", borderRadius: 14, padding: 14 },
  toastT: { color: "#EEF4F0", fontSize: 14, textAlign: "center" },
});
