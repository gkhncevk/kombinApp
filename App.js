/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║        OUTFIT. — Kombin Atölyesi   iOS / Android App            ║
 * ║        Single-file React Native (Expo)                          ║
 * ╠══════════════════════════════════════════════════════════════════╣
 * ║  Kurulum:                                                        ║
 * ║    npx create-expo-app OutfitApp                                 ║
 * ║    cd OutfitApp                                                  ║
 * ║    npx expo install react-native-safe-area-context \             ║
 * ║         react-native-screens expo-image-picker                   ║
 * ║    cp OutfitApp.jsx App.js                                       ║
 * ║    npx expo start --ios                                          ║
 * ╠══════════════════════════════════════════════════════════════════╣
 * ║  API Endpoints:                                                  ║
 * ║    GET  /health                                                  ║
 * ║    GET  /api/products?limit=500                                  ║
 * ║    POST /api/compatibility      { outfit_items }                 ║
 * ║    POST /api/recommend          { outfit_items, top_k }          ║
 * ║    POST /api/complete-outfit    { partial_outfit,                ║
 * ║                                   required_categories,           ║
 * ║                                   target_size }                  ║
 * ║    POST /api/custom-product/compare { name, category,           ║
 * ║                                       description,               ║
 * ║                                       image_base64 }             ║
 * ╚══════════════════════════════════════════════════════════════════╝
 */

import React, {
  useState, useEffect, useCallback,
  useRef, useMemo, createContext, useContext,
} from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity,
  ScrollView, FlatList, TextInput, Image, ActivityIndicator,
  Modal, Animated, Dimensions, Platform, StatusBar, Alert,
  RefreshControl, KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';

// ─────────────────────────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────────────────────────
// Simulator: localhost   |   Gerçek cihaz: 'http://192.168.x.x:8000'
const API_BASE      = 'http://localhost:8000';
const ITEMS_PER_PAGE = 18;
const { width: SW } = Dimensions.get('window');
const CARD_W        = Math.floor((SW - 16 * 2 - 12) / 2);  // 2-col grid

// ─────────────────────────────────────────────────────────────────────────────
// DESIGN TOKENS
// ─────────────────────────────────────────────────────────────────────────────
const C = {
  orange:      '#FF6A00',
  orangeDark:  '#E55D00',
  orangeLight: '#FFF0E0',
  black:  '#1A1A1A',
  white:  '#FFFFFF',
  cream:  '#FDF8F3',
  g100:   '#F5F5F5',
  g200:   '#E8E8E8',
  g300:   '#D4D4D4',
  g500:   '#737373',
  g700:   '#404040',
  green:      '#2D6A4F',
  greenLight: '#D8F3DC',
  red:        '#C42B2B',
  redLight:   '#FFE0E0',
  blue:       '#0466C8',
  blueLight:  '#D6EAFF',
};

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────
const CAT_LABEL = {
  Tops:'Üst Giyim', Bottoms:'Alt Giyim', Shoes:'Ayakkabı',
  Accessories:'Aksesuar', Innerwear:'İç Giyim', Outerwear:'Dış Giyim',
  'All-body':'Elbise', Unknown:'Diğer',
};
const catLabel = c => CAT_LABEL[c] || c;

const CAT_EMOJI = {
  Tops:'👕', Bottoms:'👖', Shoes:'👟', Accessories:'💍',
  Innerwear:'🩱', Outerwear:'🧥', 'All-body':'👗',
};
const catEmoji = c => CAT_EMOJI[c] || '👔';

const ALL_CATS = ['Tops','Bottoms','Shoes','Accessories','Innerwear','Outerwear'];

const productImage = id =>
  id ? `${API_BASE}/data/archive/images_256_256/${id.slice(0,3)}/${id}.jpg` : null;

const scoreColor = s => s>=0.80?C.green : s>=0.60?C.blue : s>=0.40?C.orange : C.red;
const scoreLabel = s => s>=0.80?'Mükemmel Uyum' : s>=0.60?'İyi Uyum' : s>=0.40?'Orta Uyum' : 'Düşük Uyum';
const pct        = s => `${Math.round(s * 100)}%`;

// ─────────────────────────────────────────────────────────────────────────────
// API LAYER
// ─────────────────────────────────────────────────────────────────────────────
class ApiError extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

async function apiFetch(path, opts = {}) {
  const ctrl  = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...opts,
      signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', ...opts.headers },
    });
    clearTimeout(timer);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new ApiError(err.detail || `HTTP ${res.status}`, res.status);
    }
    return res.json();
  } catch (e) {
    clearTimeout(timer);
    if (e.name === 'AbortError') throw new ApiError('İstek zaman aşımına uğradı', 408);
    throw e;
  }
}

const API = {
  health:    ()           => apiFetch('/health'),
  products:  (n=500)      => apiFetch(`/api/products?limit=${n}`),

  compatibility: items    => apiFetch('/api/compatibility', {
    method:'POST', body: JSON.stringify({ outfit_items: items }),
  }),

  recommend: (items, k=6) => apiFetch('/api/recommend', {
    method:'POST', body: JSON.stringify({ outfit_items: items, top_k: k }),
  }),

  complete: (partial, required_categories, target_size) => apiFetch('/api/complete-outfit', {
    method:'POST', body: JSON.stringify({ partial_outfit: partial, required_categories, target_size }),
  }),

  /** Kendi ürününü H&M katalogundakilerle karşılaştır */
  customCompare: (name, category, description, image_base64) =>
    apiFetch('/api/custom-product/compare', {
      method:'POST',
      body: JSON.stringify({ name, category, description, image_base64 }),
    }),
};

// ─────────────────────────────────────────────────────────────────────────────
// TOAST CONTEXT
// ─────────────────────────────────────────────────────────────────────────────
const ToastCtx = createContext(null);

function ToastProvider({ children }) {
  const [msg, setMsg]   = useState('');
  const [type, setType] = useState('default');
  const [vis, setVis]   = useState(false);
  const timer = useRef(null);
  const oy    = useRef(new Animated.Value(0)).current;

  const show = useCallback((message, kind='default') => {
    clearTimeout(timer.current);
    setMsg(message); setType(kind); setVis(true);
    Animated.timing(oy, { toValue:1, duration:200, useNativeDriver:true }).start();
    timer.current = setTimeout(() =>
      Animated.timing(oy, { toValue:0, duration:250, useNativeDriver:true })
        .start(() => setVis(false)), 2600);
  }, [oy]);

  const bg = type==='success' ? C.green : type==='error' ? C.red : C.black;

  return (
    <ToastCtx.Provider value={show}>
      {children}
      {vis && (
        <Animated.View pointerEvents="none" style={[S.toastWrap, { opacity: oy }]}>
          <View style={[S.toast, { backgroundColor: bg }]}>
            <Text style={S.toastTxt}>{msg}</Text>
          </View>
        </Animated.View>
      )}
    </ToastCtx.Provider>
  );
}
const useToast = () => useContext(ToastCtx);

// ─────────────────────────────────────────────────────────────────────────────
// OUTFIT CONTEXT
// ─────────────────────────────────────────────────────────────────────────────
const OutfitCtx = createContext(null);

function OutfitProvider({ children }) {
  const [outfit, setOutfit] = useState([]);

  // product: { product_id, name, category, image?, isCustom? }
  const toggle = useCallback(product => {
    setOutfit(prev => {
      const idx = prev.findIndex(x => x.id === product.product_id);
      if (idx >= 0) return prev.filter((_,i) => i !== idx);
      return [...prev, {
        id:       product.product_id,
        name:     product.name,
        category: product.category,
        image:    product.image ?? productImage(product.product_id),
        isCustom: product.isCustom ?? false,
      }];
    });
  }, []);

  const addCustom = useCallback(item => {
    // item: { id, name, category, imageUri, isCustom:true }
    setOutfit(prev => {
      if (prev.find(x => x.id === item.id)) return prev;
      return [...prev, item];
    });
  }, []);

  const remove     = useCallback(id => setOutfit(p => p.filter(x => x.id !== id)), []);
  const clear      = useCallback(() => setOutfit([]), []);
  const isInOutfit = useCallback(id => outfit.some(x => x.id === id), [outfit]);

  const value = useMemo(
    () => ({ outfit, toggle, addCustom, remove, clear, isInOutfit }),
    [outfit, toggle, addCustom, remove, clear, isInOutfit]
  );
  return <OutfitCtx.Provider value={value}>{children}</OutfitCtx.Provider>;
}
const useOutfit = () => useContext(OutfitCtx);

// ─────────────────────────────────────────────────────────────────────────────
// SMALL REUSABLES
// ─────────────────────────────────────────────────────────────────────────────

/** Büyük bölüm kartı */
function Section({ title, badge, badgeColor, children }) {
  return (
    <View style={S.section}>
      <View style={S.sectionHead}>
        <Text style={S.sectionTitle}>{title}</Text>
        {badge != null && (
          <View style={[S.countBadge, badgeColor && { backgroundColor: badgeColor+'20', borderColor: badgeColor }]}>
            <Text style={[S.countBadgeTxt, badgeColor && { color: badgeColor }]}>{badge}</Text>
          </View>
        )}
      </View>
      {children}
    </View>
  );
}

/** Aksiyon butonu */
function ActionBtn({ label, dark, disabled, loading, onPress, style }) {
  return (
    <TouchableOpacity
      style={[S.actionBtn, dark?S.actionBtnDark:S.actionBtnOutline, disabled&&S.btnDisabled, style]}
      onPress={onPress}
      disabled={disabled || loading}
    >
      {loading
        ? <ActivityIndicator size="small" color={dark?C.white:C.black} />
        : <Text style={[S.actionBtnTxt, dark&&{color:C.white}]}>{label}</Text>
      }
    </TouchableOpacity>
  );
}

/** Form satırı: etiket + içerik */
function FormRow({ label, children }) {
  return (
    <View style={S.formRow}>
      <Text style={S.formLabel}>{label}</Text>
      {children}
    </View>
  );
}

/** Küçük ürün kartı (öneri / tamamlama sonuçları) */
function MiniCard({ item, score }) {
  return (
    <View style={S.miniCard}>
      <View style={S.miniThumb}>
        <Image source={{ uri: item.image }} style={S.miniImg} resizeMode="contain" />
        {score != null && (
          <View style={[S.miniScore, { backgroundColor: scoreColor(score) }]}>
            <Text style={S.miniScoreTxt}>{pct(score)}</Text>
          </View>
        )}
      </View>
      <Text style={S.miniName} numberOfLines={2}>{item.name}</Text>
      <Text style={S.miniCat}>{catLabel(item.category)}</Text>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT: ProductCard (katalog grid)
// ─────────────────────────────────────────────────────────────────────────────
function ProductCard({ product, score, onPress, onLongPress }) {
  const { isInOutfit } = useOutfit();
  const selected = isInOutfit(product.product_id);
  const scale    = useRef(new Animated.Value(1)).current;

  const pi = () => Animated.spring(scale, { toValue:0.95, speed:50, useNativeDriver:true }).start();
  const po = () => Animated.spring(scale, { toValue:1.00, speed:50, useNativeDriver:true }).start();

  return (
    <TouchableOpacity activeOpacity={1} onPress={onPress} onLongPress={onLongPress}
      onPressIn={pi} onPressOut={po} delayLongPress={380}>
      <Animated.View style={[S.card, {width:CARD_W}, selected&&S.cardSelected, {transform:[{scale}]}]}>

        {/* Seçildi köşe rozeti */}
        {selected && (
          <View style={S.cardBadge} pointerEvents="none">
            <Text style={S.cardBadgeTick}>✓</Text>
          </View>
        )}

        {/* Görsel — emoji fallback altında */}
        <View style={S.cardThumb}>
          <View style={S.cardFallback} pointerEvents="none">
            <Text style={S.cardEmoji}>{catEmoji(product.category)}</Text>
          </View>
          <Image source={{ uri: product.image }} style={S.cardImg} resizeMode="contain" />
        </View>

        {/* Bilgi */}
        <View style={S.cardInfo}>
          <Text style={S.cardName} numberOfLines={2}>{product.name}</Text>
          <Text style={S.cardCat}>{catLabel(product.category)}</Text>
          {score!=null && <Text style={[S.cardScore,{color:scoreColor(score)}]}>{pct(score)}</Text>}
        </View>
      </Animated.View>
    </TouchableOpacity>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT: ProductDetailSheet (iOS pageSheet modal)
// ─────────────────────────────────────────────────────────────────────────────
function ProductDetailSheet({ product, visible, onClose, onFindSimilar }) {
  const { isInOutfit, toggle } = useOutfit();
  const toast = useToast();
  if (!product) return null;

  const inOutfit = isInOutfit(product.product_id);

  const handleToggle = () => {
    const wasIn = inOutfit;
    toggle(product);
    toast(wasIn ? `"${product.name}" çıkarıldı` : `"${product.name}" eklendi`, wasIn?'default':'success');
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={S.sheetSafe} edges={['top','bottom']}>

        {/* Üst çubuk */}
        <View style={S.sheetTopBar}>
          <View style={S.sheetHandle} />
          <TouchableOpacity style={S.sheetCloseBtn} onPress={onClose} hitSlop={16}>
            <Text style={S.sheetCloseTxt}>✕</Text>
          </TouchableOpacity>
        </View>

        <ScrollView bounces showsVerticalScrollIndicator={false}>
          {/* Görsel */}
          <View style={S.sheetImgWrap}>
            <View style={S.sheetImgFallback}>
              <Text style={{fontSize:72}}>{catEmoji(product.category)}</Text>
            </View>
            <Image source={{ uri: product.image }} style={S.sheetImg} resizeMode="contain" />
          </View>

          {/* Detaylar */}
          <View style={S.sheetBody}>
            <View style={S.catPill}>
              <Text style={S.catPillTxt}>{catLabel(product.category)}</Text>
            </View>
            <Text style={S.sheetName}>{product.name}</Text>
            <Text style={S.sheetDesc}>{product.description || 'Bu ürün için açıklama bulunmuyor.'}</Text>
            <View style={S.sheetMetaBox}>
              <Text style={S.sheetMetaLbl}>Ürün ID</Text>
              <Text style={S.sheetMetaVal}>{product.product_id}</Text>
            </View>
          </View>
        </ScrollView>

        {/* Aksiyon butonları */}
        <View style={S.sheetActions}>
          <TouchableOpacity
            style={[S.sheetBtn, inOutfit ? S.sheetBtnDanger : S.sheetBtnPrimary]}
            onPress={handleToggle}
          >
            <Text style={S.sheetBtnTxt}>{inOutfit ? 'Kombinden Çıkar' : 'Kombine Ekle'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[S.sheetBtn, S.sheetBtnOutline]}
            onPress={() => { onClose(); onFindSimilar(product.product_id); }}
          >
            <Text style={[S.sheetBtnTxt,{color:C.black}]}>Benzerleri Bul</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT: Animasyonlu ScoreBar
// ─────────────────────────────────────────────────────────────────────────────
function ScoreBar({ name, score }) {
  const color = scoreColor(score);
  const anim  = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(anim, { toValue: score, duration:700, useNativeDriver:false }).start();
  }, [score]);
  return (
    <View style={S.sbarRow}>
      <Text style={S.sbarName} numberOfLines={1}>{name}</Text>
      <View style={S.sbarTrack}>
        <Animated.View style={[S.sbarFill, { backgroundColor:color, flex:anim }]} />
        <Animated.View style={[S.sbarRest, { flex: Animated.subtract(1,anim) }]} />
      </View>
      <Text style={[S.sbarVal,{color}]}>{Math.round(score*100)}%</Text>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SCREEN: Katalog
// ─────────────────────────────────────────────────────────────────────────────
function CatalogScreen() {
  const { toggle, isInOutfit } = useOutfit();
  const toast = useToast();

  const [allProducts, setAll]  = useState([]);
  const [loading, setLoading]  = useState(true);
  const [refreshing, setRef]   = useState(false);
  const [apiErr, setApiErr]    = useState(null);
  const [query, setQuery]      = useState('');
  const [cats, setCats]        = useState(new Set(ALL_CATS));
  const [page, setPage]        = useState(1);
  const [overlay, setOverlay]  = useState(null);  // { title, items, scores }
  const [detail, setDetail]    = useState(null);

  // ── Yükleme ──────────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    setApiErr(null);
    try {
      const data = await API.products(500);
      setAll((data.products||[]).map(p => ({...p, image: productImage(p.product_id)})));
    } catch(e) {
      setApiErr(e.message);
      toast('Ürünler yüklenemedi — API çalışıyor mu?', 'error');
    } finally { setLoading(false); setRef(false); }
  }, [toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); setOverlay(null); }, [query, cats]);

  // ── Filtre ───────────────────────────────────────────────────────────────
  const display = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allProducts.filter(p => {
      const c = cats.size===0 || cats.has(p.category);
      const s = !q || p.name.toLowerCase().includes(q) || p.product_id.startsWith(q);
      return c && s;
    });
  }, [allProducts, cats, query]);

  const active  = overlay ? overlay.items : display;
  const total   = Math.ceil(active.length / ITEMS_PER_PAGE);
  const pageProd = active.slice((page-1)*ITEMS_PER_PAGE, page*ITEMS_PER_PAGE);

  const toggleCat = useCallback(c => setCats(p => {
    const n = new Set(p); n.has(c)?n.delete(c):n.add(c); return n;
  }), []);

  const allOn = cats.size === ALL_CATS.length;

  // ── Uzun bas ekle/çıkar ────────────────────────────────────────────────
  const longPress = useCallback(product => {
    const adding = !isInOutfit(product.product_id);
    toggle(product);
    toast(adding?`"${product.name}" eklendi`:`"${product.name}" çıkarıldı`, adding?'success':'default');
  }, [toggle, isInOutfit, toast]);

  // ── Benzerleri bul ────────────────────────────────────────────────────
  const findSimilar = useCallback(async id => {
    setOverlay({ title:'Benzer Ürünler', items:[], scores:[], loading:true });
    setPage(1);
    try {
      const data = await API.recommend([id], 8);
      if (data.recommendations?.length) {
        const items = data.recommendations.map(p => ({...p, image: productImage(p.product_id)}));
        setOverlay({ title:'Benzer Ürünler', items, scores: data.scores||[], loading:false });
        // Yeni ürünleri havuza ekle (detay sheet için)
        setAll(prev => {
          const ex = new Set(prev.map(x=>x.product_id));
          return [...prev, ...items.filter(x=>!ex.has(x.product_id))];
        });
        toast(`${items.length} benzer ürün bulundu`, 'success');
      } else {
        setOverlay({ title:'Benzer Ürünler', items:[], scores:[], loading:false });
        toast('Benzer ürün bulunamadı', 'error');
      }
    } catch(e) { setOverlay(null); toast('Bağlantı hatası', 'error'); }
  }, [toast]);

  // ── FlatList renderItem ────────────────────────────────────────────────
  const renderItem = useCallback(({ item, index }) => (
    <ProductCard
      product={item}
      score={overlay?.scores?.[index] ?? null}
      onPress={() => setDetail(allProducts.find(p=>p.product_id===item.product_id)||item)}
      onLongPress={() => longPress(item)}
    />
  ), [overlay, allProducts, longPress]);

  // ── Sayfalama bileşeni ─────────────────────────────────────────────────
  const Pager = total>1 ? (
    <View style={S.pager}>
      <TouchableOpacity style={[S.pageBtn, page<=1&&S.pageBtnOff]} disabled={page<=1} onPress={()=>setPage(p=>p-1)}>
        <Text style={[S.pageBtnTxt, page<=1&&S.pageBtnTxtOff]}>← Önceki</Text>
      </TouchableOpacity>
      <Text style={S.pageInfo}>{page} / {total}</Text>
      <TouchableOpacity style={[S.pageBtn, page>=total&&S.pageBtnOff]} disabled={page>=total} onPress={()=>setPage(p=>p+1)}>
        <Text style={[S.pageBtnTxt, page>=total&&S.pageBtnTxtOff]}>Sonraki →</Text>
      </TouchableOpacity>
    </View>
  ) : null;

  // ── Render ──────────────────────────────────────────────────────────────
  return (
    <View style={S.screen}>
      {/* Arama */}
      <View style={S.searchBar}>
        <Text style={S.searchIco}>🔍</Text>
        <TextInput
          style={S.searchIn}
          placeholder="Ürün adı veya ID ara..."
          placeholderTextColor={C.g300}
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
          clearButtonMode="while-editing"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <View style={S.searchCount}>
          <Text style={S.searchCountTxt}>{active.length}</Text>
        </View>
      </View>

      {/* Kategori chip'leri */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false}
        style={S.chipScroll} contentContainerStyle={S.chipScrollIn}>
        {ALL_CATS.map(c => (
          <TouchableOpacity key={c} style={[S.chip, cats.has(c)&&S.chipOn]} onPress={()=>toggleCat(c)}>
            <Text style={[S.chipTxt, cats.has(c)&&S.chipTxtOn]}>{catLabel(c)}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity style={S.chipAll} onPress={()=>setCats(allOn?new Set():new Set(ALL_CATS))}>
          <Text style={S.chipAllTxt}>{allOn?'Tümünü Kaldır':'Tümünü Seç'}</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Overlay banner (benzerleri bul sonucu) */}
      {overlay && (
        <View style={S.overlayBanner}>
          <View style={{flexDirection:'row', alignItems:'center', gap:8}}>
            <Text style={S.overlayTitle}>{overlay.title}</Text>
            {overlay.loading && <ActivityIndicator size="small" color={C.green} />}
          </View>
          <TouchableOpacity style={S.overlayClose} onPress={()=>{setOverlay(null);setPage(1);}} hitSlop={12}>
            <Text style={S.overlayCloseTxt}>✕</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Grid / Loading / Error */}
      {loading ? (
        <View style={S.center}>
          <ActivityIndicator size="large" color={C.orange} />
          <Text style={S.loadTxt}>Ürünler yükleniyor...</Text>
        </View>
      ) : apiErr ? (
        <View style={S.center}>
          <Text style={{fontSize:40, marginBottom:12}}>⚠️</Text>
          <Text style={S.errTxt}>API'ye ulaşılamadı</Text>
          <Text style={S.errSub}>{apiErr}</Text>
          <TouchableOpacity style={S.retryBtn} onPress={load}>
            <Text style={S.retryTxt}>Tekrar Dene</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={pageProd}
          keyExtractor={i=>i.product_id}
          renderItem={renderItem}
          numColumns={2}
          columnWrapperStyle={S.cardRow}
          contentContainerStyle={S.cardGrid}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing}
              onRefresh={()=>{setRef(true);load();}} tintColor={C.orange} />
          }
          ListEmptyComponent={
            <View style={S.center}>
              <Text style={{fontSize:32,marginBottom:8}}>🔍</Text>
              <Text style={S.emptyTxt}>Ürün bulunamadı</Text>
            </View>
          }
          ListFooterComponent={Pager}
          removeClippedSubviews
          initialNumToRender={12}
          maxToRenderPerBatch={12}
          windowSize={5}
        />
      )}

      {/* Detay sheet */}
      <ProductDetailSheet
        product={detail}
        visible={!!detail}
        onClose={()=>setDetail(null)}
        onFindSimilar={id=>{setDetail(null); findSimilar(id);}}
      />
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SCREEN: Kendi Ürününü Ekle  (web'deki "Kendi Ürünün" sekmesinin mobil karşılığı)
// ─────────────────────────────────────────────────────────────────────────────
function CustomProductScreen() {
  const { addCustom } = useOutfit();
  const toast = useToast();

  const [name, setName]         = useState('');
  const [category, setCategory] = useState('Tops');
  const [desc, setDesc]         = useState('');
  const [imgUri, setImgUri]     = useState(null);   // local URI
  const [imgB64, setImgB64]     = useState(null);   // base64 for API

  const [catOpen, setCatOpen]   = useState(false);  // kategori picker modal

  const [similarLoading, setSL] = useState(false);
  const [similarResult, setSR]  = useState(null);   // { items, scores }
  const [addLoading, setAL]     = useState(false);

  // ── Görsel seçici ────────────────────────────────────────────────────────
  const pickImage = useCallback(async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      toast('Fotoğraf galerisine erişim izni gerekiyor. Ayarlar > Uygulama izinleri', 'error');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      base64: true,
      allowsEditing: true,
      aspect: [3, 4],
    });
    if (!result.canceled && result.assets?.length) {
      const asset = result.assets[0];
      setImgUri(asset.uri);
      setImgB64(asset.base64 ?? null);
    }
  }, [toast]);

  const removeImage = () => { setImgUri(null); setImgB64(null); setSR(null); };

  // ── Benzerleri bul ────────────────────────────────────────────────────────
  const findSimilar = async () => {
    if (!name.trim()) { toast('Ürün adı girin', 'error'); return; }
    if (!imgB64)      { toast('Önce bir görsel seçin', 'error'); return; }
    setSL(true); setSR(null);
    try {
      const data = await API.customCompare(name.trim(), category, desc, imgB64);
      if (data.matches?.length) {
        setSR({
          items:  data.matches.map(p => ({...p, image: productImage(p.product_id)})),
          scores: data.scores || [],
        });
        toast(`${data.matches.length} benzer ürün bulundu`, 'success');
      } else {
        toast('Benzer ürün bulunamadı', 'error');
      }
    } catch(e) {
      toast(e.message || 'API hatası', 'error');
    } finally { setSL(false); }
  };

  // ── Kombine ekle ──────────────────────────────────────────────────────────
  const addToOutfit = () => {
    if (!name.trim()) { toast('Ürün adı girin', 'error'); return; }
    addCustom({
      id:       'custom_' + Date.now(),
      name:     name.trim(),
      category,
      image:    imgUri,
      isCustom: true,
    });
    toast(`"${name.trim()}" kombine eklendi`, 'success');
    // Formu sıfırla
    setName(''); setDesc(''); setImgUri(null); setImgB64(null); setSR(null);
  };

  // ── Kategori Picker Modal ─────────────────────────────────────────────────
  const CatPicker = (
    <Modal visible={catOpen} animationType="slide" presentationStyle="pageSheet" onRequestClose={()=>setCatOpen(false)}>
      <SafeAreaView style={S.sheetSafe} edges={['top','bottom']}>
        <View style={S.sheetTopBar}>
          <View style={S.sheetHandle} />
          <TouchableOpacity style={S.sheetCloseBtn} onPress={()=>setCatOpen(false)} hitSlop={16}>
            <Text style={S.sheetCloseTxt}>✕</Text>
          </TouchableOpacity>
        </View>
        <Text style={[S.sectionTitle, {margin:20, marginBottom:8}]}>Kategori Seç</Text>
        <ScrollView contentContainerStyle={{paddingHorizontal:16, paddingBottom:32}}>
          {ALL_CATS.map(c => (
            <TouchableOpacity key={c} style={[S.catPickRow, category===c&&S.catPickRowOn]}
              onPress={()=>{ setCategory(c); setCatOpen(false); }}>
              <Text style={[S.catPickEmoji]}>{catEmoji(c)}</Text>
              <Text style={[S.catPickTxt, category===c&&S.catPickTxtOn]}>{catLabel(c)}</Text>
              {category===c && <Text style={{color:C.orange, fontWeight:'800', fontSize:18}}>✓</Text>}
            </TouchableOpacity>
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView style={S.screen} behavior={Platform.OS==='ios'?'padding':'height'}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={S.customScroll}
        keyboardShouldPersistTaps="handled">

        {/* ── Başlık ── */}
        <View style={S.customHeader}>
          <Text style={S.customTitle}>Kendi Ürününü Ekle</Text>
          <Text style={S.customSubtitle}>
            Gardırobundaki ürünü analiz et, benzerleri bul veya kombine ekle
          </Text>
        </View>

        {/* ── Görsel alanı ── */}
        {imgUri ? (
          <View style={S.imgPreviewWrap}>
            <Image source={{ uri: imgUri }} style={S.imgPreview} resizeMode="contain" />
            <TouchableOpacity style={S.imgRemoveBtn} onPress={removeImage}>
              <Text style={S.imgRemoveTxt}>✕</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={S.imgDropzone} onPress={pickImage}>
            <Text style={S.imgDropzoneIcon}>📷</Text>
            <Text style={S.imgDropzoneTxt}>Galeriden görsel seç</Text>
            <Text style={S.imgDropzoneHint}>PNG veya JPG · 3:4 oranı önerilir</Text>
          </TouchableOpacity>
        )}

        {/* ── Ürün adı ── */}
        <FormRow label="Ürün Adı">
          <TextInput
            style={S.textIn}
            placeholder="Örn: Mavi Pamuklu T-Shirt"
            placeholderTextColor={C.g300}
            value={name}
            onChangeText={setName}
            maxLength={120}
          />
        </FormRow>

        {/* ── Kategori ── */}
        <FormRow label="Kategori">
          <TouchableOpacity style={S.catSelector} onPress={()=>setCatOpen(true)}>
            <Text style={S.catSelectorEmoji}>{catEmoji(category)}</Text>
            <Text style={S.catSelectorTxt}>{catLabel(category)}</Text>
            <Text style={S.catSelectorArrow}>▼</Text>
          </TouchableOpacity>
        </FormRow>

        {/* ── Açıklama ── */}
        <FormRow label="Açıklama (opsiyonel)">
          <TextInput
            style={[S.textIn, S.textArea]}
            placeholder="Renk, kumaş, beden bilgisi..."
            placeholderTextColor={C.g300}
            value={desc}
            onChangeText={setDesc}
            multiline
            numberOfLines={3}
            maxLength={400}
          />
        </FormRow>

        {/* ── Aksiyon butonları ── */}
        <View style={S.customBtns}>
          <ActionBtn
            label="Benzerleri Bul"
            dark
            loading={similarLoading}
            disabled={!name.trim() || !imgB64}
            onPress={findSimilar}
            style={{flex:1}}
          />
          <ActionBtn
            label="Kombine Ekle"
            loading={addLoading}
            disabled={!name.trim()}
            onPress={addToOutfit}
            style={{flex:1}}
          />
        </View>

        {/* ── Benzer ürün sonuçları ── */}
        {similarLoading && (
          <View style={[S.center, {marginTop:24}]}>
            <ActivityIndicator size="large" color={C.orange} />
            <Text style={S.loadTxt}>Ürününüz analiz ediliyor...</Text>
          </View>
        )}

        {similarResult && !similarLoading && (
          <View style={{marginTop:8}}>
            <View style={S.resultBanner}>
              <Text style={S.resultBannerTxt}>
                "{name}" için Benzer Ürünler ({similarResult.items.length})
              </Text>
              <TouchableOpacity onPress={()=>setSR(null)} hitSlop={12}>
                <Text style={S.resultBannerClose}>✕</Text>
              </TouchableOpacity>
            </View>
            <View style={S.miniGrid}>
              {similarResult.items.map((item, i) => (
                <MiniCard key={item.product_id} item={item} score={similarResult.scores[i] ?? null} />
              ))}
            </View>
          </View>
        )}

      </ScrollView>
      {CatPicker}
    </KeyboardAvoidingView>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SCREEN: Kombin (outfit yönetim ekranı)
// ─────────────────────────────────────────────────────────────────────────────
function OutfitScreen() {
  const { outfit, remove, clear } = useOutfit();
  const toast = useToast();

  const [compat, setCompat]        = useState(null);
  const [compatL, setCompatL]      = useState(false);
  const [recos, setRecos]          = useState(null);
  const [recoL, setRecoL]          = useState(false);
  const [wantCats, setWantCats]    = useState(new Set(['Tops','Bottoms','Accessories']));
  const [compL, setCompL]          = useState(false);
  const [compResult, setCompResult]= useState(null);

  const ids      = outfit.map(x => x.id);
  const catSet   = new Set(outfit.map(x => x.category));

  useEffect(() => { setCompat(null); setRecos(null); setCompResult(null); }, [outfit.length]);

  // ── Uyumluluk ─────────────────────────────────────────────────────────────
  const checkCompat = async () => {
    if (ids.length < 2) { toast('En az 2 ürün seçin', 'error'); return; }
    setCompatL(true);
    try {
      const d = await API.compatibility(ids);
      setCompat(d);
      toast(`Uyumluluk: ${pct(d.score)}`, d.score>=0.60?'success':'default');
    } catch(e) { toast(e.message||'Hesaplama hatası','error'); }
    finally { setCompatL(false); }
  };

  // ── Öneriler ──────────────────────────────────────────────────────────────
  const getRecos = async () => {
    if (ids.length < 1) { toast('En az 1 ürün seçin','error'); return; }
    setRecoL(true); setRecos(null);
    try {
      const d = await API.recommend(ids, 6);
      if (d.recommendations?.length) {
        setRecos({ items: d.recommendations.map(p=>({...p, image:productImage(p.product_id)})), scores: d.scores||[] });
        toast(`${d.recommendations.length} öneri bulundu`,'success');
      } else toast('Öneri bulunamadı','error');
    } catch(e) { toast(e.message||'Bağlantı hatası','error'); }
    finally { setRecoL(false); }
  };

  // ── Kombini tamamla ───────────────────────────────────────────────────────
  const doComplete = async () => {
    const targets = [...wantCats].filter(c => !catSet.has(c));
    if (targets.length===0) { toast('Kategori seçin veya hepsi zaten kombinde','error'); return; }
    if (ids.length===0)     { toast('Önce bir ürün seçin','error'); return; }
    setCompL(true); setCompResult(null);
    try {
      const d = await API.complete(ids, targets, ids.length + targets.length);
      if (d.added_items?.length) {
        const added = d.added_items.map(p => ({...p, image: productImage(p.product_id)}));
        setCompResult(added);
        toast(`${added.length} ürün eklendi!`,'success');
        setTimeout(checkCompat, 700);
      } else toast('Tamamlama için uygun ürün bulunamadı','error');
    } catch(e) { toast(e.message||'Bağlantı hatası','error'); }
    finally { setCompL(false); }
  };

  const toggleWant = c => setWantCats(p => { const n=new Set(p); n.has(c)?n.delete(c):n.add(c); return n; });

  const confirmClear = () => Alert.alert(
    'Kombini Temizle',
    'Tüm seçimler kaldırılacak. Emin misin?',
    [{ text:'Vazgeç', style:'cancel' },
     { text:'Temizle', style:'destructive', onPress:()=>{ clear(); toast('Kombin temizlendi'); } }]
  );

  // ── Boş durum ──────────────────────────────────────────────────────────────
  if (outfit.length===0) {
    return (
      <View style={[S.center, S.screen]}>
        <Text style={{fontSize:64, marginBottom:20}}>👗</Text>
        <Text style={S.emptyBigTtl}>Kombin Boş</Text>
        <Text style={S.emptyBigSub}>
          <Text style={{fontWeight:'700',color:C.orange}}>Katalog</Text> ekranında bir ürüne{'\n'}
          uzun bas → kombine eklensin{'\n\n'}
          Kendi ürününü eklemek için{'\n'}
          <Text style={{fontWeight:'700',color:C.orange}}>Kendi Ürünüm</Text> sekmesini kullan
        </Text>
      </View>
    );
  }

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <ScrollView style={S.screen} showsVerticalScrollIndicator={false}
      contentContainerStyle={{paddingBottom:48}}>

      {/* Seçili ürünler */}
      <Section title="Seçilen Kombin" badge={outfit.length}>
        {outfit.map(item => (
          <View key={item.id} style={S.outfitRow}>
            <View style={S.outfitThumb}>
              {item.image
                ? <Image source={{ uri: item.image }} style={S.outfitThumbImg} resizeMode="cover" />
                : <Text style={{fontSize:22}}>{catEmoji(item.category)}</Text>
              }
            </View>
            <View style={S.outfitInfo}>
              <Text style={S.outfitName} numberOfLines={1}>
                {item.name}{item.isCustom?' (Özel)':''}
              </Text>
              <Text style={S.outfitCat}>{catLabel(item.category)}</Text>
            </View>
            <TouchableOpacity style={S.outfitRemove} hitSlop={8}
              onPress={()=>{ remove(item.id); toast(`"${item.name}" çıkarıldı`); }}>
              <Text style={S.outfitRemoveTxt}>✕</Text>
            </TouchableOpacity>
          </View>
        ))}
        <TouchableOpacity style={S.clearBtn} onPress={confirmClear}>
          <Text style={S.clearBtnTxt}>Kombini Temizle</Text>
        </TouchableOpacity>
      </Section>

      {/* Aksiyon butonları */}
      <View style={S.actionRow}>
        <ActionBtn label="Uyumluluk Kontrolü" dark loading={compatL}
          disabled={ids.length<2 || compatL} onPress={checkCompat} style={{flex:1}} />
        <ActionBtn label="Öneriler Al" loading={recoL}
          disabled={recoL} onPress={getRecos} style={{flex:1}} />
      </View>

      {/* Uyumluluk skoru */}
      {compat && (
        <Section title="Uyumluluk Skoru">
          <View style={S.scoreCenter}>
            <Text style={[S.scoreBig,{color:scoreColor(compat.score)}]}>{pct(compat.score)}</Text>
            <View style={[S.scorePill,{borderColor:scoreColor(compat.score),backgroundColor:scoreColor(compat.score)+'18'}]}>
              <Text style={[S.scorePillTxt,{color:scoreColor(compat.score)}]}>{scoreLabel(compat.score)}</Text>
            </View>
          </View>
          {compat.details?.items?.map(i => (
            <ScoreBar key={i.product_id} name={i.name} score={i.score} />
          ))}
        </Section>
      )}

      {/* Kombini Tamamla */}
      <Section title="Kombini Tamamla">
        <View style={S.completeBody}>
          <Text style={S.completeSub}>Eklenecek kategorileri seç:</Text>
          <View style={S.completeCats}>
            {ALL_CATS.map(c => {
              const inO    = catSet.has(c);
              const wanted = wantCats.has(c);
              return (
                <TouchableOpacity key={c}
                  style={[S.compChip, wanted&&!inO&&S.compChipOn, inO&&S.compChipDone]}
                  onPress={()=>!inO&&toggleWant(c)} disabled={inO}>
                  <Text style={[S.compChipTxt, wanted&&!inO&&S.compChipTxtOn, inO&&S.compChipTxtDone]}>
                    {inO?'✓ ':''}{catLabel(c)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <ActionBtn label="Kombini Tamamla ✨" loading={compL}
            disabled={compL} onPress={doComplete} style={{marginTop:6}} />
        </View>
      </Section>

      {/* Tamamlama sonucu */}
      {compResult && (
        <Section title="Eklenen Ürünler" badge={compResult.length} badgeColor={C.green}>
          <View style={S.miniGrid}>
            {compResult.map((item,i) => <MiniCard key={item.product_id} item={item} />)}
          </View>
        </Section>
      )}

      {/* Öneriler */}
      {recos && (
        <Section title="Önerilen Ürünler">
          <View style={S.miniGrid}>
            {recos.items.map((item,i) => (
              <MiniCard key={item.product_id} item={item} score={recos.scores[i]??null} />
            ))}
          </View>
        </Section>
      )}
    </ScrollView>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT: Header
// ─────────────────────────────────────────────────────────────────────────────
function AppHeader({ status }) {
  const { outfit } = useOutfit();
  const ok = status==='ok' || status==='degraded';
  return (
    <View style={S.header}>
      <View style={S.headerInner}>
        <Text style={S.headerLogo}>OUTFIT<Text style={{color:C.orange}}>.</Text></Text>
        {outfit.length>0 && (
          <View style={S.headerPill}>
            <Text style={S.headerPillTxt}>{outfit.length} ürün seçildi</Text>
          </View>
        )}
        <View style={S.statusRow}>
          <View style={[S.statusDot,{backgroundColor:ok?'#40C057':C.g500}]} />
          <Text style={S.statusTxt}>{ok?'Aktif':'Offline'}</Text>
        </View>
      </View>
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT: BottomTabBar  (3 sekme: Katalog | Kendi Ürünüm | Kombin)
// ─────────────────────────────────────────────────────────────────────────────
function TabBar({ tab, onTab }) {
  const { outfit } = useOutfit();
  const insets     = useSafeAreaInsets();

  const tabs = [
    { key:'catalog', label:'Katalog',       icon:'🛍️' },
    { key:'custom',  label:'Kendi Ürünüm',  icon:'📷' },
    { key:'outfit',  label:'Kombin',         icon:'✨', badge: outfit.length },
  ];

  return (
    <View style={[S.tabBar, {paddingBottom: insets.bottom||8}]}>
      {tabs.map(t => {
        const active = tab===t.key;
        return (
          <TouchableOpacity key={t.key} style={S.tabItem} onPress={()=>onTab(t.key)} activeOpacity={0.7}>
            {active && <View style={S.tabActiveBar} />}
            <View style={S.tabIconWrap}>
              <Text style={S.tabIcon}>{t.icon}</Text>
              {(t.badge??0)>0 && (
                <View style={S.tabBadge}>
                  <Text style={S.tabBadgeTxt}>{(t.badge)>99?'99+':(t.badge)}</Text>
                </View>
              )}
            </View>
            <Text style={[S.tabLabel, active&&S.tabLabelActive]}>{t.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// ROOT
// ─────────────────────────────────────────────────────────────────────────────
function AppContent() {
  const [tab, setTab]    = useState('catalog');
  const [status, setSt]  = useState('loading');

  useEffect(() => {
    API.health().then(d=>setSt(d.status||'ok')).catch(()=>setSt('down'));
  }, []);

  return (
    <View style={S.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.black} />
      <AppHeader status={status} />
      <View style={{flex:1}}>
        {tab==='catalog' && <CatalogScreen />}
        {tab==='custom'  && <CustomProductScreen />}
        {tab==='outfit'  && <OutfitScreen />}
      </View>
      <TabBar tab={tab} onTab={setTab} />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <OutfitProvider>
        <ToastProvider>
          <AppContent />
        </ToastProvider>
      </OutfitProvider>
    </SafeAreaProvider>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// STYLES
// ─────────────────────────────────────────────────────────────────────────────
const S = StyleSheet.create({
  // Temel layout
  root:   { flex:1, backgroundColor:C.black },
  screen: { flex:1, backgroundColor:C.cream },
  center: { flex:1, alignItems:'center', justifyContent:'center', padding:24 },

  // ── Header ──────────────────────────────────────────────────────────────────
  header:     { backgroundColor:C.black, borderBottomWidth:2.5, borderBottomColor:C.orange },
  headerInner:{ flexDirection:'row', alignItems:'center', gap:10,
    paddingHorizontal:20,
    paddingTop: Platform.OS==='ios' ? 52 : (StatusBar.currentHeight||0)+8,
    paddingBottom:12 },
  headerLogo: { fontSize:22, fontWeight:'800', color:C.white, letterSpacing:-0.5, flex:1 },
  headerPill: { backgroundColor:C.orange+'28', borderWidth:1, borderColor:C.orange,
    paddingHorizontal:10, paddingVertical:4 },
  headerPillTxt:{ fontSize:11, fontWeight:'700', color:C.orange, textTransform:'uppercase', letterSpacing:0.3 },
  statusRow:  { flexDirection:'row', alignItems:'center', gap:5 },
  statusDot:  { width:7, height:7, borderRadius:4 },
  statusTxt:  { fontSize:11, color:C.g300, fontWeight:'500', textTransform:'uppercase', letterSpacing:0.4 },

  // ── Tab Bar ─────────────────────────────────────────────────────────────────
  tabBar:       { flexDirection:'row', backgroundColor:C.white,
    borderTopWidth:2.5, borderTopColor:C.black, paddingTop:8 },
  tabItem:      { flex:1, alignItems:'center', paddingTop:6, paddingBottom:4, position:'relative' },
  tabActiveBar: { position:'absolute', top:0, left:'12%', right:'12%', height:3, backgroundColor:C.orange },
  tabIconWrap:  { position:'relative', marginBottom:3 },
  tabIcon:      { fontSize:22 },
  tabLabel:     { fontSize:10, color:C.g500, fontWeight:'500' },
  tabLabelActive:{ color:C.orange, fontWeight:'700' },
  tabBadge:     { position:'absolute', top:-5, right:-8, backgroundColor:C.orange,
    minWidth:17, height:17, borderRadius:9, alignItems:'center', justifyContent:'center',
    paddingHorizontal:3, borderWidth:2, borderColor:C.white },
  tabBadgeTxt:  { fontSize:8, fontWeight:'800', color:C.black },

  // ── Search ──────────────────────────────────────────────────────────────────
  searchBar:    { flexDirection:'row', alignItems:'center', marginHorizontal:16, marginTop:14,
    backgroundColor:C.white, borderWidth:2.5, borderColor:C.black, height:46 },
  searchIco:    { paddingHorizontal:12, fontSize:16 },
  searchIn:     { flex:1, fontSize:15, color:C.black, height:'100%' },
  searchCount:  { borderLeftWidth:1.5, borderLeftColor:C.g200, paddingHorizontal:12,
    height:'100%', justifyContent:'center' },
  searchCountTxt:{ fontSize:12, fontWeight:'700', color:C.g500 },

  // ── Category chips ───────────────────────────────────────────────────────────
  chipScroll:   { marginTop:10, marginBottom:4 },
  chipScrollIn: { paddingHorizontal:16, gap:8, alignItems:'center' },
  chip:         { paddingHorizontal:14, paddingVertical:7, backgroundColor:C.white,
    borderWidth:2, borderColor:C.g200 },
  chipOn:       { backgroundColor:C.black, borderColor:C.black },
  chipTxt:      { fontSize:12, fontWeight:'600', color:C.black },
  chipTxtOn:    { color:C.white },
  chipAll:      { paddingHorizontal:8 },
  chipAllTxt:   { fontSize:11, color:C.g500, textDecorationLine:'underline', fontWeight:'500' },

  // ── Overlay banner ───────────────────────────────────────────────────────────
  overlayBanner:{ flexDirection:'row', alignItems:'center', justifyContent:'space-between',
    marginHorizontal:16, marginTop:8, paddingHorizontal:14, paddingVertical:10,
    backgroundColor:C.greenLight, borderWidth:2, borderColor:C.green },
  overlayTitle: { fontSize:13, fontWeight:'700', color:C.green, textTransform:'uppercase', letterSpacing:0.4 },
  overlayClose: { width:28, height:28, alignItems:'center', justifyContent:'center',
    borderWidth:1.5, borderColor:C.green },
  overlayCloseTxt:{ fontSize:14, fontWeight:'700', color:C.green },

  // ── Product grid ─────────────────────────────────────────────────────────────
  cardGrid: { paddingTop:12, paddingHorizontal:16, paddingBottom:16 },
  cardRow:  { gap:12, marginBottom:12, justifyContent:'space-between' },

  // ── Product card ─────────────────────────────────────────────────────────────
  card:         { backgroundColor:C.white, borderWidth:2.5, borderColor:C.black, overflow:'hidden' },
  cardSelected: { borderColor:C.orange },
  cardBadge:    { position:'absolute', top:0, right:0, zIndex:10, width:30, height:30,
    alignItems:'center', justifyContent:'center', backgroundColor:C.orange },
  cardBadgeTick:{ fontSize:13, fontWeight:'800', color:C.black },
  cardThumb:    { width:'100%', aspectRatio:3/4, backgroundColor:C.g100,
    alignItems:'center', justifyContent:'center', borderBottomWidth:2, borderBottomColor:C.black,
    overflow:'hidden', position:'relative' },
  cardFallback: { position:'absolute', alignItems:'center', justifyContent:'center', zIndex:0 },
  cardEmoji:    { fontSize:38 },
  cardImg:      { width:'100%', height:'100%', position:'absolute', zIndex:1 },
  cardInfo:     { padding:10 },
  cardName:     { fontSize:12, fontWeight:'600', color:C.black, lineHeight:16 },
  cardCat:      { fontSize:10, fontWeight:'700', color:C.g500,
    textTransform:'uppercase', letterSpacing:0.5, marginTop:3 },
  cardScore:    { fontSize:12, fontWeight:'800', marginTop:4 },

  // ── Pagination ───────────────────────────────────────────────────────────────
  pager:       { flexDirection:'row', alignItems:'center', justifyContent:'center',
    gap:16, marginTop:4, marginBottom:8, paddingTop:14, borderTopWidth:2, borderTopColor:C.g200 },
  pageBtn:     { paddingHorizontal:16, paddingVertical:9, borderWidth:2, borderColor:C.black, backgroundColor:C.white },
  pageBtnOff:  { opacity:0.3 },
  pageBtnTxt:  { fontSize:13, fontWeight:'700', color:C.black },
  pageBtnTxtOff:{ color:C.g500 },
  pageInfo:    { fontSize:14, fontWeight:'700', color:C.black, minWidth:50, textAlign:'center' },

  // ── Error/Empty/Loading states ───────────────────────────────────────────────
  loadTxt:  { marginTop:12, fontSize:14, color:C.g500, fontWeight:'500' },
  errTxt:   { fontSize:18, fontWeight:'700', color:C.black, marginBottom:8, textAlign:'center' },
  errSub:   { fontSize:13, color:C.g500, textAlign:'center', marginBottom:20 },
  retryBtn: { backgroundColor:C.orange, paddingHorizontal:24, paddingVertical:12,
    borderWidth:2, borderColor:C.black },
  retryTxt: { fontSize:14, fontWeight:'700', color:C.black },
  emptyTxt: { fontSize:15, color:C.g500, fontWeight:'500' },
  emptyBigTtl:{ fontSize:26, fontWeight:'800', color:C.black, marginBottom:14, letterSpacing:-0.5 },
  emptyBigSub:{ fontSize:15, color:C.g500, textAlign:'center', lineHeight:26 },

  // ── Product Detail Sheet ──────────────────────────────────────────────────────
  sheetSafe:     { flex:1, backgroundColor:C.white },
  sheetTopBar:   { alignItems:'center', paddingTop:14, paddingBottom:6, position:'relative' },
  sheetHandle:   { width:40, height:4, backgroundColor:C.g300, borderRadius:2 },
  sheetCloseBtn: { position:'absolute', right:16, top:12, width:34, height:34,
    alignItems:'center', justifyContent:'center', borderWidth:2, borderColor:C.black },
  sheetCloseTxt: { fontSize:15, fontWeight:'800', color:C.black },
  sheetImgWrap:  { width:'100%', aspectRatio:1, backgroundColor:C.g100,
    borderBottomWidth:2.5, borderBottomColor:C.black, alignItems:'center', justifyContent:'center',
    overflow:'hidden', position:'relative' },
  sheetImgFallback:{ position:'absolute', alignItems:'center', justifyContent:'center' },
  sheetImg:      { width:'100%', height:'100%', position:'absolute' },
  sheetBody:     { padding:22, gap:14 },
  catPill:       { alignSelf:'flex-start', paddingHorizontal:12, paddingVertical:5,
    backgroundColor:C.orangeLight, borderWidth:1.5, borderColor:C.orange },
  catPillTxt:    { fontSize:11, fontWeight:'700', color:C.orangeDark,
    textTransform:'uppercase', letterSpacing:0.5 },
  sheetName:     { fontSize:22, fontWeight:'800', color:C.black, letterSpacing:-0.4 },
  sheetDesc:     { fontSize:14, color:C.g500, lineHeight:22 },
  sheetMetaBox:  { flexDirection:'row', justifyContent:'space-between', paddingTop:10,
    borderTopWidth:1, borderTopColor:C.g200 },
  sheetMetaLbl:  { fontSize:12, color:C.g500, fontWeight:'500' },
  sheetMetaVal:  { fontSize:12, color:C.black, fontWeight:'600' },
  sheetActions:  { padding:16, gap:10, borderTopWidth:2, borderTopColor:C.g200 },
  sheetBtn:      { paddingVertical:14, alignItems:'center', justifyContent:'center', borderWidth:2.5 },
  sheetBtnPrimary:{ backgroundColor:C.black, borderColor:C.black },
  sheetBtnDanger: { backgroundColor:C.red, borderColor:C.red },
  sheetBtnOutline:{ backgroundColor:C.white, borderColor:C.black },
  sheetBtnTxt:   { fontSize:15, fontWeight:'700', color:C.white },

  // ── ScoreBar ──────────────────────────────────────────────────────────────────
  sbarRow:  { flexDirection:'row', alignItems:'center', gap:10, marginBottom:10 },
  sbarName: { fontSize:12, color:C.black, fontWeight:'500', width:100 },
  sbarTrack:{ flex:1, height:8, flexDirection:'row', overflow:'hidden', borderWidth:1.5, borderColor:C.g200 },
  sbarFill: { height:'100%' },
  sbarRest: { height:'100%', backgroundColor:C.g100 },
  sbarVal:  { fontSize:12, fontWeight:'700', width:36, textAlign:'right' },

  // ── Section ────────────────────────────────────────────────────────────────────
  section:    { margin:16, marginBottom:0, backgroundColor:C.white,
    borderWidth:2.5, borderColor:C.black, padding:16 },
  sectionHead:{ flexDirection:'row', alignItems:'center', marginBottom:14, gap:8 },
  sectionTitle:{ fontSize:12, fontWeight:'800', color:C.black,
    textTransform:'uppercase', letterSpacing:0.6, flex:1 },
  countBadge:  { minWidth:26, height:26, borderRadius:13, backgroundColor:C.orange,
    alignItems:'center', justifyContent:'center', paddingHorizontal:6,
    borderWidth:2, borderColor:C.black },
  countBadgeTxt:{ fontSize:11, fontWeight:'800', color:C.black },

  // ── Outfit rows ───────────────────────────────────────────────────────────────
  outfitRow:     { flexDirection:'row', alignItems:'center', paddingVertical:10,
    borderTopWidth:1, borderTopColor:C.g100, gap:12 },
  outfitThumb:   { width:50, height:50, backgroundColor:C.g100,
    alignItems:'center', justifyContent:'center', overflow:'hidden' },
  outfitThumbImg:{ width:'100%', height:'100%' },
  outfitInfo:    { flex:1 },
  outfitName:    { fontSize:13, fontWeight:'600', color:C.black },
  outfitCat:     { fontSize:11, color:C.g500, fontWeight:'500', marginTop:2 },
  outfitRemove:  { width:30, height:30, alignItems:'center', justifyContent:'center',
    borderWidth:1.5, borderColor:C.g300 },
  outfitRemoveTxt:{ fontSize:14, fontWeight:'700', color:C.g500 },
  clearBtn:      { marginTop:14, paddingVertical:10, alignItems:'center',
    borderWidth:1.5, borderColor:C.red },
  clearBtnTxt:   { fontSize:13, fontWeight:'700', color:C.red },

  // ── Action buttons ────────────────────────────────────────────────────────────
  actionRow:     { flexDirection:'row', margin:16, marginBottom:0, gap:12 },
  actionBtn:     { paddingVertical:14, alignItems:'center', justifyContent:'center',
    borderWidth:2.5, minHeight:48 },
  actionBtnDark: { backgroundColor:C.black, borderColor:C.black },
  actionBtnOutline:{ backgroundColor:C.white, borderColor:C.black },
  actionBtnTxt:  { fontSize:12, fontWeight:'800', color:C.black,
    textTransform:'uppercase', letterSpacing:0.4 },
  btnDisabled:   { opacity:0.38 },

  // ── Score display ─────────────────────────────────────────────────────────────
  scoreCenter: { alignItems:'center', paddingVertical:16, gap:10 },
  scoreBig:    { fontSize:54, fontWeight:'900', letterSpacing:-2 },
  scorePill:   { paddingHorizontal:16, paddingVertical:6, borderWidth:2 },
  scorePillTxt:{ fontSize:13, fontWeight:'700' },

  // ── Complete outfit ────────────────────────────────────────────────────────────
  completeBody:{ gap:10 },
  completeSub: { fontSize:13, color:C.g500, fontWeight:'500' },
  completeCats:{ flexDirection:'row', flexWrap:'wrap', gap:8 },
  compChip:    { paddingHorizontal:12, paddingVertical:7, borderWidth:2,
    borderColor:C.g200, backgroundColor:C.white },
  compChipOn:  { borderColor:C.orange, backgroundColor:C.orangeLight },
  compChipDone:{ borderColor:C.g200, backgroundColor:C.g100 },
  compChipTxt: { fontSize:12, fontWeight:'600', color:C.black },
  compChipTxtOn:{ color:C.orangeDark },
  compChipTxtDone:{ color:C.g300, textDecorationLine:'line-through' },

  // ── Mini card grid ────────────────────────────────────────────────────────────
  miniGrid: { flexDirection:'row', flexWrap:'wrap', gap:10 },
  miniCard: { width:(SW-32-10*2)/3, backgroundColor:C.g100 },
  miniThumb:{ aspectRatio:3/4, backgroundColor:C.g200, overflow:'hidden', position:'relative' },
  miniImg:  { width:'100%', height:'100%' },
  miniScore:{ position:'absolute', bottom:4, right:4, paddingHorizontal:5, paddingVertical:2 },
  miniScoreTxt:{ fontSize:9, fontWeight:'800', color:C.white },
  miniName: { fontSize:10, fontWeight:'600', color:C.black, padding:6, paddingBottom:2, lineHeight:13 },
  miniCat:  { fontSize:9, color:C.g500, fontWeight:'600', textTransform:'uppercase',
    paddingHorizontal:6, paddingBottom:6, letterSpacing:0.3 },

  // ── Kendi Ürünüm ekranı ───────────────────────────────────────────────────────
  customScroll:    { padding:16, paddingBottom:48 },
  customHeader:    { marginBottom:20 },
  customTitle:     { fontSize:22, fontWeight:'800', color:C.black, letterSpacing:-0.5, marginBottom:6 },
  customSubtitle:  { fontSize:14, color:C.g500, lineHeight:21 },

  // Görsel alanı
  imgDropzone:  { borderWidth:2.5, borderColor:C.black, borderStyle:'dashed',
    backgroundColor:C.g100, paddingVertical:36, alignItems:'center', justifyContent:'center',
    marginBottom:16, gap:6 },
  imgDropzoneIcon:{ fontSize:32 },
  imgDropzoneTxt: { fontSize:15, fontWeight:'600', color:C.black },
  imgDropzoneHint:{ fontSize:12, color:C.g500 },

  imgPreviewWrap:{ position:'relative', marginBottom:16, borderWidth:2.5, borderColor:C.black },
  imgPreview:   { width:'100%', aspectRatio:3/4, backgroundColor:C.g100 },
  imgRemoveBtn: { position:'absolute', top:8, right:8, width:32, height:32,
    backgroundColor:C.black, alignItems:'center', justifyContent:'center' },
  imgRemoveTxt: { color:C.white, fontWeight:'800', fontSize:16 },

  // Form elemanları
  formRow:   { marginBottom:14 },
  formLabel: { fontSize:11, fontWeight:'700', color:C.g700,
    textTransform:'uppercase', letterSpacing:0.6, marginBottom:6 },
  textIn:    { backgroundColor:C.white, borderWidth:2.5, borderColor:C.black,
    paddingHorizontal:14, paddingVertical:11, fontSize:15, color:C.black },
  textArea:  { height:88, textAlignVertical:'top' },

  // Kategori seçici
  catSelector:    { flexDirection:'row', alignItems:'center', backgroundColor:C.white,
    borderWidth:2.5, borderColor:C.black, paddingHorizontal:14, paddingVertical:13, gap:10 },
  catSelectorEmoji:{ fontSize:20 },
  catSelectorTxt: { flex:1, fontSize:15, color:C.black, fontWeight:'500' },
  catSelectorArrow:{ fontSize:12, color:C.g500 },

  // Kategori picker satırı
  catPickRow:    { flexDirection:'row', alignItems:'center', paddingVertical:16,
    paddingHorizontal:4, borderBottomWidth:1, borderBottomColor:C.g100, gap:14 },
  catPickRowOn:  { backgroundColor:C.orangeLight },
  catPickEmoji:  { fontSize:24 },
  catPickTxt:    { flex:1, fontSize:16, color:C.black, fontWeight:'500' },
  catPickTxtOn:  { color:C.orange, fontWeight:'700' },

  customBtns:    { flexDirection:'row', gap:12, marginTop:6, marginBottom:24 },

  // Benzer ürün sonuç banner
  resultBanner:  { flexDirection:'row', alignItems:'center', justifyContent:'space-between',
    paddingHorizontal:14, paddingVertical:10, backgroundColor:C.greenLight,
    borderWidth:2, borderColor:C.green, marginBottom:10 },
  resultBannerTxt:{ fontSize:12, fontWeight:'700', color:C.green, flex:1 },
  resultBannerClose:{ fontSize:16, fontWeight:'800', color:C.green, marginLeft:8 },

  // ── Toast ──────────────────────────────────────────────────────────────────────
  toastWrap:{ position:'absolute', bottom:100, left:0, right:0,
    alignItems:'center', zIndex:9999 },
  toast:    { paddingHorizontal:22, paddingVertical:13, borderWidth:2.5,
    borderColor:C.black, maxWidth:SW-48,
    shadowColor:C.black, shadowOffset:{width:4,height:4}, shadowOpacity:1, shadowRadius:0,
    elevation:8 },
  toastTxt: { fontSize:13, fontWeight:'700', color:C.white, textAlign:'center' },
});