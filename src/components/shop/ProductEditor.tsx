import { useState, useRef, useCallback, useEffect, type ClipboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ProductLivePreview } from "./ProductLivePreview";
import { ProductGifGenerator } from "./ProductGifGenerator";
import { ProductWizard } from "./ProductWizard";
import { ProductAppearancePanel } from "./ProductAppearancePanel";
import { ProductAudioManager } from "./ProductAudioManager";
import { ProductShortVideosManager } from "./ProductShortVideosManager";
import { ProductVideo, fetchProductVideos, fetchProductVideoData, saveProductVideos, fetchProductThemeSettings, upsertProductThemeSettings, saveProductAppearance, type ProductThemeSettings } from "@/lib/productAppearance";
import { Palette as PaletteIcon, Mic, FileDown } from "lucide-react";
import { DigitalFilesManager } from "./DigitalFilesManager";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { prepareImageForUpload, formatSize } from "@/lib/imageCompress";
import { splitVariantOptions } from "@/lib/productVariants";
import { toVideoEmbedUrl } from "@/lib/sanitizeProductHtml";
import {
  DEFAULT_PRODUCT_BLOCKS,
  PRODUCT_SECTION_LABELS,
  normalizeSectionOrder,
  type ProductSectionKey,
  type ProductSectionOrder,
} from "@/lib/productSections";
import {
  ArrowLeft, Save, Plus, X, Upload, Image as ImageIcon, DollarSign,
  Bold, Italic, Underline, Strikethrough, AlignLeft, AlignCenter, AlignRight, AlignJustify,
  List, ListOrdered, Link as LinkIcon, Video, Type, Palette, Undo, Redo,
  ChevronDown, Eye, Layers, Package, Settings, Search as SearchIcon, ShoppingCart, BarChart3,
  Minus, Code, Smile, Table, ExternalLink, Store, MapPin, Tag, Loader2, Film,
  ArrowUp, ArrowDown, GripVertical, Download
} from "lucide-react";
import {
  DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

function SortableSectionRow({ id, idx, label }: { id: string; idx: number; label: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className="flex items-center justify-between gap-2 p-2.5 rounded-lg border bg-muted/30"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="inline-flex items-center justify-center h-6 w-6 rounded-md bg-background text-xs font-bold border">
          {idx + 1}
        </span>
        <span className="text-sm font-medium truncate">{label}</span>
      </div>
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="h-7 w-7 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted touch-none cursor-grab active:cursor-grabbing"
        aria-label="Glisser pour réordonner"
      >
        <GripVertical className="h-4 w-4" />
      </button>
    </div>
  );
}

function SectionLayoutPanel({
  order,
  onChange,
}: {
  order: ProductSectionOrder;
  onChange: (next: ProductSectionOrder) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const setLayout = (layout: "image_left" | "image_right") => onChange({ ...order, layout });
  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = order.blocks.indexOf(active.id as ProductSectionKey);
    const newIdx = order.blocks.indexOf(over.id as ProductSectionKey);
    if (oldIdx < 0 || newIdx < 0) return;
    onChange({ ...order, blocks: arrayMove(order.blocks, oldIdx, newIdx) });
  };
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label className="text-sm">Position de l'image (desktop)</Label>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant={order.layout === "image_left" ? "default" : "outline"}
            size="sm"
            onClick={() => setLayout("image_left")}
            className="h-9"
          >
            Image à gauche
          </Button>
          <Button
            type="button"
            variant={order.layout === "image_right" ? "default" : "outline"}
            size="sm"
            onClick={() => setLayout("image_right")}
            className="h-9"
          >
            Image à droite
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Sur mobile, l'image reste toujours en premier.</p>
      </div>

      <div className="space-y-2">
        <Label className="text-sm">Ordre des blocs d'informations</Label>
        <p className="text-xs text-muted-foreground">
          Glissez-déposez chaque bloc avec la poignée pour le repositionner librement.
        </p>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={order.blocks} strategy={verticalListSortingStrategy}>
            <div className="space-y-1.5">
              {order.blocks.map((key, idx) => (
                <SortableSectionRow
                  key={key}
                  id={key}
                  idx={idx}
                  label={PRODUCT_SECTION_LABELS[key]}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </div>
  );
}

const CATEGORIES = [
  "Mode & Vêtements", "Électronique", "Beauté & Soins", "Maison & Déco",
  "Alimentation", "Sport", "Accessoires", "Digital", "Autre"
];

const FONT_SIZE_PRESETS = [
  { size: "14", label: "Petit", hint: "Détails" },
  { size: "16", label: "Normal", hint: "Lecture mobile" },
  { size: "18", label: "Confort", hint: "Texte important" },
  { size: "20", label: "Grand", hint: "Accroche" },
  { size: "24", label: "Titre", hint: "Section" },
];

const COLORS = [
  "#000000", "#333333", "#666666", "#999999", "#CCCCCC", "#FFFFFF",
  "#FF0000", "#FF6600", "#FFCC00", "#00CC00", "#0066FF", "#9933FF",
  "#FF3399", "#FF9966", "#FFFF00", "#66FF66", "#66CCFF", "#CC99FF",
];

const toProductSlug = (value: string) =>
  (value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const makeLocalId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface PendingProductImage {
  id: string;
  file: File;
  previewUrl: string;
}

const EMOJIS = [
  "😀","😂","😍","🥰","😎","🤩","🔥","✅","⭐","💯","🎉","💪",
  "❤️","💚","💙","💛","🧡","💜","🖤","🤍","👍","👏","🙏","💰",
  "🛒","📦","🎁","✨","⚡","🏷️","📣","🚀","💎","🌟","👑","🔔",
  "⚠️","🆕","🔝","♻️","🌿","🍃","💊","🧴","🧪","💄","👗","👟",
];

const SYMBOLS = [
  "•","◦","▪","▫","■","□","●","○","★","☆","✓","✔","✗","✘","→","←","↑","↓","↔","⇒","⇐","⇑","⇓",
  "©","®","™","§","¶","†","‡","°","№","℃","℉","µ",
  "±","×","÷","≠","≈","≤","≥","∞","∑","∏","√","∫","∂","∆","Ω","π","α","β","γ","θ","λ","φ","ψ",
  "€","$","£","¥","¢","₣","₹","₽","₩","₺","«","»","“","”","‘","’","–","—","…","·","¿","¡",
  "①","②","③","④","⑤","⑥","⑦","⑧","⑨","⑩",
];

interface ProductImage {
  id: string;
  image_url: string;
  is_primary: boolean;
  display_order: number;
}

interface ProductData {
  name: string;
  description: string;
  short_description: string;
  price: number;
  compare_at_price: number;
  category: string;
  stock_quantity: number;
  is_digital: boolean;
  is_published: boolean;
  is_featured: boolean;
  sku: string;
  weight: number;
  slug?: string;
  seo_title?: string;
  seo_description?: string;
  bundle_offers?: BundleOffer[];
  bundle_position?: string;
  bundle_title?: string;
  variants?: VariantGroup[];
  section_order?: ProductSectionOrder;
  videos?: ProductVideo[];
  // Réglage stocké à part (product_theme_settings) ; porté ici pour qu'un nouveau produit puisse l'enregistrer à la création.
  allow_out_of_stock_orders?: boolean;
}

export interface BundleOffer {
  quantity: number;
  price: number;
  label?: string;
}

export interface VariantGroup {
  name: string;        // ex: "Taille", "Couleur"
  options: string[];   // ex: ["S","M","L"]
}

export const BUNDLE_POSITIONS: { value: string; label: string }[] = [
  { value: "under_image", label: "Sous l'image du produit" },
  { value: "after_price", label: "Sous le prix" },
  { value: "after_countdown", label: "Sous le compte à rebours" },
  { value: "after_description", label: "Après la description" },
  { value: "above_cta", label: "Juste avant le bouton commander" },
];

interface ProductEditorProps {
  initialData?: ProductData;
  existingImages?: ProductImage[];
  isEditing: boolean;
  onSave: (data: ProductData, newImages: File[]) => Promise<boolean | void> | boolean | void;
  onAutoSave?: (data: ProductData) => Promise<boolean | void> | boolean | void;
  onCancel: () => void;
  onUploadImage?: (file: File) => Promise<boolean> | boolean;
  onDeleteImage?: (imageId: string) => void;
  onSetPrimaryImage?: (imageId: string) => void;
  onReorderImages?: (orderedIds: string[]) => void;
  saving?: boolean;
  shopSlug?: string;
  shopActivated?: boolean;
  shopPublished?: boolean;
  productId?: string;
  shop?: { id: string; subscription_plan?: string | null; subscription_active_until?: string | null; gifs_generated_count?: number | null; gifs_period_start?: string | null };
}

export function ProductEditor({
  initialData, existingImages = [], isEditing, onSave, onAutoSave, onCancel, onUploadImage, onDeleteImage, onSetPrimaryImage, onReorderImages, saving,
  shopSlug, shopActivated, shopPublished, productId, shop,
}: ProductEditorProps) {
  const [product, setProduct] = useState<ProductData>(initialData || {
    name: "", description: "", short_description: "", price: 0, compare_at_price: 0,
    category: "Autre", stock_quantity: 10, is_digital: false, is_published: true,
    sku: "", weight: 0, is_featured: false, slug: "",
    bundle_offers: initialData?.bundle_offers || [], bundle_position: initialData?.bundle_position || "after_countdown",
    bundle_title: initialData?.bundle_title || "",
    variants: initialData?.variants || [],
    section_order: initialData?.section_order || { layout: "image_left", blocks: [...DEFAULT_PRODUCT_BLOCKS] },
    videos: initialData?.videos || [],
  });
  const [newImages, setNewImages] = useState<PendingProductImage[]>([]);
  const [validatingImages, setValidatingImages] = useState(false);
  const [localSaving, setLocalSaving] = useState(false);
  const [autoSaveState, setAutoSaveState] = useState<"idle" | "pending" | "saving" | "saved" | "error">("idle");
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showFontSize, setShowFontSize] = useState(false);
  const [currentFontSize, setCurrentFontSize] = useState<string>("16");
  const [showTextColor, setShowTextColor] = useState(false);
  const [showBgColor, setShowBgColor] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [showSymbol, setShowSymbol] = useState(false);
  const [showTablePicker, setShowTablePicker] = useState(false);
  const [tableRows, setTableRows] = useState(2);
  const [tableCols, setTableCols] = useState(2);
  const [activeFmt, setActiveFmt] = useState({ bold: false, italic: false, underline: false, strike: false, ordered: false, unordered: false });
  // Prix de revient : sert uniquement au calcul de marge affiché ici. Il n'est pas enregistré, car la table des produits
  // est lisible par les visiteurs de la boutique.
  const [costPrice, setCostPrice] = useState(0);
  const editorRef = useRef<HTMLDivElement>(null);
  // La barre d'outils du texte se colle juste sous l'en-tête fixe de la page ; sa hauteur varie (ligne d'état mobile).
  const topBarRef = useRef<HTMLDivElement>(null);
  const [topBarHeight, setTopBarHeight] = useState(96);
  useEffect(() => {
    const el = topBarRef.current;
    if (!el) return;
    const measure = () => setTopBarHeight(el.offsetHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const editorInitialized = useRef(false);
  const pendingImagesRef = useRef<PendingProductImage[]>([]);
  const savedSelection = useRef<{ range: Range; capturedAt: number } | null>(null);
  const { toast } = useToast();
  const [editorMode, setEditorMode] = useState<"assistant" | "expert">(isEditing ? "expert" : "assistant");

  const addPendingImage = useCallback((file: File): PendingProductImage => ({
    id: makeLocalId(),
    file,
    previewUrl: URL.createObjectURL(file),
  }), []);

  const removePendingImage = useCallback((imageId: string) => {
    setNewImages(prev => {
      const target = prev.find(img => img.id === imageId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter(img => img.id !== imageId);
    });
  }, []);

  useEffect(() => {
    pendingImagesRef.current = newImages;
  }, [newImages]);

  useEffect(() => {
    return () => {
      pendingImagesRef.current.forEach(img => URL.revokeObjectURL(img.previewUrl));
    };
  }, []);

  const [videoSectionTitle, setVideoSectionTitle] = useState<string>("Vidéos Shorts & Démonstrations");
  const [videoSectionSubtitle, setVideoSectionSubtitle] = useState<string>("Découvrez le produit en action et les avis vidéos authentiques de nos clients.");
  const [allowOutOfStockOrders, setAllowOutOfStockOrders] = useState<boolean>(true);

  useEffect(() => {
    if (productId) {
      fetchProductVideoData(productId).then((data) => {
        if (data.videos && data.videos.length > 0) {
          setProduct((prev) => ({ ...prev, videos: data.videos }));
        }
        if (data.section_title !== undefined) setVideoSectionTitle(data.section_title);
        if (data.section_subtitle !== undefined) setVideoSectionSubtitle(data.section_subtitle);
      });
      fetchProductThemeSettings(productId).then((ts) => {
        if (ts?.custom_css_settings?.allow_out_of_stock_orders !== undefined) {
          setAllowOutOfStockOrders(Boolean(ts.custom_css_settings.allow_out_of_stock_orders));
        }
      });
    }
  }, [productId]);

  const handleToggleAllowOutOfStock = async (checked: boolean) => {
    const previous = allowOutOfStockOrders;
    setAllowOutOfStockOrders(checked);
    // Produit pas encore créé : le choix voyage avec la fiche et est enregistré à la création (voir ShopEditor).
    setProduct((prev) => ({ ...prev, allow_out_of_stock_orders: checked }));
    if (productId && shop?.id) {
      try {
        const existing = await fetchProductThemeSettings(productId);
        const custom = existing?.custom_css_settings || {};
        const result = await upsertProductThemeSettings({
          product_id: productId,
          shop_id: shop.id,
          ...existing,
          custom_css_settings: {
            ...custom,
            allow_out_of_stock_orders: checked,
          },
        });
        if (!result.success) throw new Error(result.error);
      } catch (e: any) {
        // L'interrupteur ne doit pas afficher un état que le serveur n'a pas enregistré.
        setAllowOutOfStockOrders(previous);
        setProduct((prev) => ({ ...prev, allow_out_of_stock_orders: previous }));
        toast({ title: "Réglage non enregistré", description: e?.message || "Réessayez dans un instant.", variant: "destructive" });
      }
    }
  };

  // Protect the user against accidental tab close / reload while images
  // are queued for upload or the autosave is still pending. The browser
  // shows its native "leave this page?" confirmation.
  useEffect(() => {
    const hasPending = newImages.length > 0 || autoSaveState === "pending" || autoSaveState === "saving";
    if (!hasPending) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [newImages.length, autoSaveState]);

  // AI image generation
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSourceImage, setAiSourceImage] = useState<string | null>(null);
  const [aiSourceFileName, setAiSourceFileName] = useState<string>("");
  const [gifOpen, setGifOpen] = useState(false);

  const handleAiSourceFile = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({ title: "Fichier invalide", description: "Sélectionnez une image.", variant: "destructive" });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast({ title: "Image trop lourde", description: "Maximum 8MB.", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAiSourceImage(reader.result as string);
      setAiSourceFileName(file.name);
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateAiImage = async (alsoDownload = false) => {
    const prompt = aiPrompt.trim();
    if (!prompt) {
      toast({ title: "Décrivez votre visuel", description: "Saisissez une description du produit.", variant: "destructive" });
      return;
    }
    setAiLoading(true);
    try {
      const body = aiSourceImage
        ? {
            mode: "image-edit",
            prompt: `En utilisant l'image du produit fournie comme référence visuelle exacte (forme, couleurs, texture, étiquettes), génère un visuel produit professionnel : ${prompt}. Conserve l'identité du produit à l'identique.`,
            sourceImage: aiSourceImage,
          }
        : {
            mode: "simple",
            prompt: `Photo produit professionnelle, fond neutre, éclairage studio. ${prompt}`,
          };
      const { data, error } = await supabase.functions.invoke("generate-ai-image", { body });
      if (error) throw error;
      // Refus ou échec renvoyé en 200 (solde épuisé, filtre de sécurité, surcharge) : le message est déjà lisible.
      if (data?.success === false && data?.error) {
        if (data.code === "credits_required") window.dispatchEvent(new Event("open-credits-dialog"));
        throw new Error(data.error);
      }
      const imageUrl: string | undefined = data?.imageUrl || data?.image_url;
      if (!imageUrl) throw new Error("Aucune image reçue");
      const res = await fetch(imageUrl);
      const blob = await res.blob();
      const ext = (blob.type.split("/")[1] || "png").split(";")[0];
      const file = new File([blob], `ai-${Date.now()}.${ext}`, { type: blob.type || "image/png" });
      setNewImages((prev) => [...prev, addPendingImage(file)]);
      if (alsoDownload) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast({ title: "✓ Image ajoutée et téléchargée", description: "Pensez à enregistrer le produit." });
      } else {
        toast({ title: "✓ Image ajoutée", description: "Pensez à enregistrer le produit." });
      }
      setAiOpen(false);
      setAiPrompt("");
      setAiSourceImage(null);
      setAiSourceFileName("");
    } catch (e: any) {
      toast({ title: "Erreur", description: e?.message || "Génération impossible", variant: "destructive" });
    } finally {
      setAiLoading(false);
    }
  };

  // Garde la zone d'édition alignée sur product.description. Deux cas la modifient depuis l'extérieur : le chargement
  // initial et l'assistant guidé (génération IA). Quand la frappe vient de la zone elle-même, le HTML est déjà identique
  // et on n'y touche pas : réécrire innerHTML pendant la frappe ramène le curseur au début (« bonjour » devenait « onjourb »).
  useEffect(() => {
    const el = editorRef.current;
    if (!el || el.getAttribute("data-code-view") === "true") return;
    const next = product.description || "";
    if (el.innerHTML === next) return;
    if (document.activeElement === el || el.contains(document.activeElement)) return;
    el.innerHTML = next;
    editorInitialized.current = true;
  }, [product.description]);

  // Instantané des champs enregistrés par l'enregistrement automatique (les vidéos et le réglage de stock ont
  // leur propre circuit). Sert à ne sauvegarder que de vraies modifications.
  // L'adresse (slug) est exclue : elle n'est enregistrée que par « Tout enregistrer », jamais à chaque pause de frappe.
  const snapshotOf = (p: ProductData) => JSON.stringify({ ...p, videos: undefined, allow_out_of_stock_orders: undefined, slug: undefined });
  const lastSavedSnapshot = useRef<string>(snapshotOf(product));
  const productRef = useRef(product);
  const onAutoSaveRef = useRef(onAutoSave);
  useEffect(() => {
    productRef.current = product;
    onAutoSaveRef.current = onAutoSave;
  });

  // Auto-save (debounced) — only when editing an existing product and a handler is provided.
  // Dépend du seul contenu de la fiche : le parent recrée onAutoSave à chaque rendu (commande reçue, upload d'image…),
  // ce qui relançait le minuteur et réécrivait la fiche sans aucune modification.
  useEffect(() => {
    if (!onAutoSaveRef.current || !isEditing) return;
    const snap = snapshotOf(product);
    if (snap === lastSavedSnapshot.current) {
      setAutoSaveState((s) => (s === "pending" ? "idle" : s));
      return;
    }
    if (!product.name?.trim() && !product.short_description?.trim()) return;
    setAutoSaveState("pending");
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(async () => {
      autoSaveTimer.current = null;
      setAutoSaveState("saving");
      try {
        const res = await onAutoSaveRef.current?.(productRef.current);
        if (res === false) {
          setAutoSaveState("error");
        } else {
          lastSavedSnapshot.current = snapshotOf(productRef.current);
          setAutoSaveState("saved");
        }
      } catch {
        setAutoSaveState("error");
      }
    }, 1500);
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, isEditing]);

  // Enregistre tout de suite ce qui attend dans le minuteur (bouton Retour). Avant, quitter dans la seconde et demie
  // suivant une modification perdait cette modification sans prévenir.
  const flushAutoSave = async (): Promise<boolean> => {
    if (autoSaveTimer.current) {
      clearTimeout(autoSaveTimer.current);
      autoSaveTimer.current = null;
    }
    const save = onAutoSaveRef.current;
    if (!save || !isEditing) return true;
    const current = productRef.current;
    const snap = snapshotOf(current);
    if (snap === lastSavedSnapshot.current) return true;
    setAutoSaveState("saving");
    try {
      const res = await save(current);
      if (res === false) {
        setAutoSaveState("error");
        return false;
      }
      lastSavedSnapshot.current = snap;
      setAutoSaveState("saved");
      return true;
    } catch {
      setAutoSaveState("error");
      return false;
    }
  };

  const handleBack = async () => {
    if (localSaving || saving) return;
    if (isEditing) {
      const ok = await flushAutoSave();
      if (!ok && !confirm("Les dernières modifications n'ont pas pu être enregistrées. Quitter quand même ?")) return;
      const typedSlug = toProductSlug(productRef.current.slug || "");
      const storedSlug = toProductSlug(initialData?.slug || "");
      if (typedSlug && typedSlug !== storedSlug && !confirm("La nouvelle adresse du produit n'est pas enregistrée (utilisez « Tout enregistrer »). Quitter quand même ?")) return;
    } else if ((product.name.trim() || product.description || newImages.length > 0) && !confirm("Ce produit n'est pas encore créé. Quitter et perdre cette saisie ?")) {
      return;
    }
    onCancel();
  };

  // Reset "saved" badge after a few seconds.
  useEffect(() => {
    if (autoSaveState !== "saved") return;
    const t = setTimeout(() => setAutoSaveState("idle"), 2500);
    return () => clearTimeout(t);
  }, [autoSaveState]);

  const closeAllDropdowns = useCallback(() => {
    setShowFontSize(false);
    setShowTextColor(false);
    setShowBgColor(false);
    setShowEmoji(false);
    setShowSymbol(false);
    setShowTablePicker(false);
  }, []);

  const isRangeInsideEditor = useCallback((range: Range | null) => {
    if (!range || !editorRef.current) return false;
    return editorRef.current.contains(range.startContainer) && editorRef.current.contains(range.endContainer);
  }, []);

  const getCurrentEditorRange = useCallback(() => {
    const sel = window.getSelection();
    if (!sel?.rangeCount) return null;
    const range = sel.getRangeAt(0);
    return isRangeInsideEditor(range) ? range : null;
  }, [isRangeInsideEditor]);

  const readFontSizeFromRange = useCallback((range: Range | null) => {
    if (!range || !editorRef.current) return "16";
    const node = range.startContainer;
    let el = (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement) as HTMLElement | null;
    while (el && el !== editorRef.current) {
      const px = Number.parseInt(el.style.fontSize || window.getComputedStyle(el).fontSize, 10);
      if (Number.isFinite(px)) return String(px);
      el = el.parentElement;
    }
    return "16";
  }, []);

  const refreshActiveFormats = useCallback(() => {
    try {
      setActiveFmt({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        strike: document.queryCommandState("strikeThrough"),
        ordered: document.queryCommandState("insertOrderedList"),
        unordered: document.queryCommandState("insertUnorderedList"),
      });
      setCurrentFontSize(readFontSizeFromRange(getCurrentEditorRange()));
    } catch {}
  }, [getCurrentEditorRange, readFontSizeFromRange]);

  const saveSelection = useCallback(() => {
    const range = getCurrentEditorRange();
    if (!range) return;
    savedSelection.current = { range: range.cloneRange(), capturedAt: Date.now() };
    setCurrentFontSize(readFontSizeFromRange(range));
  }, [getCurrentEditorRange, readFontSizeFromRange]);

  const getRangeForToolbarAction = useCallback(() => {
    const liveRange = getCurrentEditorRange();
    if (liveRange) return liveRange.cloneRange();
    const snapshot = savedSelection.current;
    if (!snapshot || Date.now() - snapshot.capturedAt > 30000) return null;
    return isRangeInsideEditor(snapshot.range) ? snapshot.range.cloneRange() : null;
  }, [getCurrentEditorRange, isRangeInsideEditor]);

  const restoreSelection = useCallback(() => {
    editorRef.current?.focus({ preventScroll: true });
    const range = getRangeForToolbarAction();
    if (!range) return;
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, [getRangeForToolbarAction]);

  const execCmd = useCallback((command: string, value?: string) => {
    restoreSelection();
    document.execCommand(command, false, value);
    editorRef.current?.focus({ preventScroll: true });
    handleEditorInput();
    refreshActiveFormats();
    saveSelection();
  }, [refreshActiveFormats, restoreSelection, saveSelection]);

  const cleanFontSizing = useCallback((root: DocumentFragment | HTMLElement) => {
    root.querySelectorAll<HTMLElement>("font,[style]").forEach((el) => {
      el.removeAttribute("size");
      el.style.fontSize = "";
      if (!el.getAttribute("style")) el.removeAttribute("style");
    });
  }, []);

  const applyFontSize = useCallback((size: string) => {
    const rangeToApply = getRangeForToolbarAction();
    if (!rangeToApply || !editorRef.current) return;
    const sel = window.getSelection();
    if (!sel) return;

    editorRef.current.focus({ preventScroll: true });
    sel.removeAllRanges();
    sel.addRange(rangeToApply);

    const range = sel.getRangeAt(0);
    const wrapper = document.createElement("span");
    wrapper.style.fontSize = `${size}px`;
    wrapper.setAttribute("data-vp-font-size", size);

    if (range.collapsed) {
      wrapper.appendChild(document.createTextNode("\u200B"));
      range.insertNode(wrapper);
      range.setStart(wrapper.firstChild || wrapper, 1);
      range.collapse(true);
    } else {
      const fragment = range.extractContents();
      cleanFontSizing(fragment);
      wrapper.appendChild(fragment);
      range.insertNode(wrapper);
      range.selectNodeContents(wrapper);
    }

    sel.removeAllRanges();
    sel.addRange(range);
    savedSelection.current = { range: range.cloneRange(), capturedAt: Date.now() };
    setCurrentFontSize(size);
    setProduct(prev => ({ ...prev, description: editorRef.current!.innerHTML }));
    refreshActiveFormats();
  }, [cleanFontSizing, getRangeForToolbarAction, refreshActiveFormats]);

  // Track the font size of the current text selection so the toolbar reflects reality
  useEffect(() => {
    const handler = () => {
      const range = getCurrentEditorRange();
      if (!range) return;
      savedSelection.current = { range: range.cloneRange(), capturedAt: Date.now() };
      setCurrentFontSize(readFontSizeFromRange(range));
      refreshActiveFormats();
    };
    document.addEventListener("selectionchange", handler);
    return () => document.removeEventListener("selectionchange", handler);
  }, [getCurrentEditorRange, readFontSizeFromRange, refreshActiveFormats]);

  // Image resize/align controls
  const [selectedEditorImage, setSelectedEditorImage] = useState<HTMLImageElement | null>(null);
  const [imageToolbar, setImageToolbar] = useState<{ top: number; left: number } | null>(null);

  const handleEditorClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    saveSelection();
    refreshActiveFormats();
    const target = e.target as HTMLElement;
    if (target.tagName === "IMG") {
      const img = target as HTMLImageElement;
      setSelectedEditorImage(img);
      img.style.outline = "2px solid #3b82f6";
      img.style.outlineOffset = "2px";
      const rect = img.getBoundingClientRect();
      const editorRect = editorRef.current?.getBoundingClientRect();
      if (editorRect) {
        setImageToolbar({ top: rect.top - editorRect.top - 44, left: rect.left - editorRect.left });
      }
    } else {
      if (selectedEditorImage) {
        selectedEditorImage.style.outline = "none";
        selectedEditorImage.style.outlineOffset = "0";
      }
      setSelectedEditorImage(null);
      setImageToolbar(null);
    }
  }, [selectedEditorImage, saveSelection, refreshActiveFormats]);

  const resizeImage = (size: string) => {
    if (!selectedEditorImage) return;
    selectedEditorImage.style.maxWidth = size;
    selectedEditorImage.style.width = size;
    selectedEditorImage.style.height = "auto";
    handleEditorInput();
  };

  const alignImage = (align: string) => {
    if (!selectedEditorImage) return;
    const wrapper = selectedEditorImage.parentElement;
    if (align === "center") {
      selectedEditorImage.style.display = "block";
      selectedEditorImage.style.marginLeft = "auto";
      selectedEditorImage.style.marginRight = "auto";
      selectedEditorImage.style.float = "none";
    } else if (align === "left") {
      selectedEditorImage.style.float = "left";
      selectedEditorImage.style.marginRight = "12px";
      selectedEditorImage.style.marginLeft = "0";
      selectedEditorImage.style.display = "inline";
    } else if (align === "right") {
      selectedEditorImage.style.float = "right";
      selectedEditorImage.style.marginLeft = "12px";
      selectedEditorImage.style.marginRight = "0";
      selectedEditorImage.style.display = "inline";
    }
    handleEditorInput();
  };

  const deleteEditorImage = () => {
    if (!selectedEditorImage) return;
    selectedEditorImage.remove();
    setSelectedEditorImage(null);
    setImageToolbar(null);
    handleEditorInput();
  };

  const uploadDescriptionImage = useCallback(async (file: File): Promise<string | null> => {
    try {
      if (!file.type.startsWith("image/")) {
        toast({
          title: "Image non ajoutée",
          description: "Importez une image JPG, PNG, WEBP ou GIF de moins de 2 Mo.",
          variant: "destructive",
        });
        return null;
      }

      const prepared = await prepareImageForUpload(file);
      if (!prepared.ok) {
        toast({ title: "Image non ajoutée", description: prepared.reason, variant: "destructive" });
        return null;
      }

      if (prepared.wasCompressed) {
        toast({
          title: "Image compressée automatiquement",
          description: `Aperçu après compression : ${formatSize(prepared.originalSize)} → ${formatSize(prepared.finalSize)} (sous 2 Mo)`,
        });
      }

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        toast({ title: "Connexion requise", description: "Reconnectez-vous pour importer l'image.", variant: "destructive" });
        return null;
      }

      const uploadFile = prepared.file;
      const ext = (uploadFile.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const randomId = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const path = `${user.id}/rich-text/${Date.now()}-${randomId}.${ext}`;
      const { error } = await supabase.storage.from("shop-images").upload(path, uploadFile, {
        cacheControl: "31536000",
        contentType: uploadFile.type || undefined,
        upsert: false,
      });

      if (error) throw error;
      const { data } = supabase.storage.from("shop-images").getPublicUrl(path);
      return data.publicUrl;
    } catch (error: any) {
      toast({
        title: "Image non sauvegardée",
        description: error?.message || "Téléversement impossible. Vérifiez que l'image fait moins de 2 Mo.",
        variant: "destructive",
      });
      return null;
    }
  }, [toast, addPendingImage]);

  const insertImage = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        toast({ title: "Téléversement de l'image…" });
        const url = await uploadDescriptionImage(file);
        if (url) {
          execCmd("insertHTML", `<img src="${url}" style="max-width:100%;height:auto;margin:12px 0;border-radius:8px;cursor:pointer;" loading="lazy" />`);
        }
      }
      (e.target as HTMLInputElement).value = "";
    };
    input.click();
  };

  const handleEditorPaste = useCallback(async (e: ClipboardEvent<HTMLDivElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imageItem = items.find((item) => item.kind === "file" && item.type.startsWith("image/"));

    if (imageItem) {
      e.preventDefault();
      const file = imageItem.getAsFile();
      if (!file) return;
      toast({ title: "Téléversement de l'image collée…" });
      const url = await uploadDescriptionImage(file);
      if (url) {
        execCmd("insertHTML", `<img src="${url}" style="max-width:100%;height:auto;margin:12px 0;border-radius:8px;cursor:pointer;" loading="lazy" />`);
      }
      return;
    }

    const html = e.clipboardData?.getData("text/html");
    if (html && /src=["']data:image/i.test(html)) {
      e.preventDefault();
      const cleaned = html.replace(/<img[^>]*src=["']data:image[^"']*["'][^>]*\/?>(\s*<\/img>)?/gi, "");
      toast({
        title: "Image non ajoutée",
        description: "Utilisez le bouton image : Ecomfy compresse puis sauvegarde l'image avant de l'ajouter.",
        variant: "destructive",
      });
      if (cleaned.trim()) execCmd("insertHTML", cleaned);
    }
  }, [execCmd, toast, uploadDescriptionImage]);

  const insertVideo = () => {
    const url = prompt("Entrez l'URL de la vidéo (YouTube ou Vimeo)");
    if (!url) return;
    // Seuls YouTube et Vimeo sont affichés sur la fiche publique : une autre adresse serait supprimée sans prévenir.
    const embedUrl = toVideoEmbedUrl(url);
    if (!embedUrl) {
      toast({ title: "Vidéo non prise en charge", description: "Collez un lien YouTube ou Vimeo.", variant: "destructive" });
      return;
    }
    const html = `<div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;margin:12px 0;border-radius:8px;"><iframe src="${embedUrl}" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0;" allowfullscreen></iframe></div>`;
    execCmd("insertHTML", html);
  };

  const insertLink = () => {
    const input = prompt("URL du lien");
    const raw = input?.trim();
    if (!raw) return;
    // Sans protocole, « monsite.com » devenait un lien relatif vers la boutique ; javascript: et consorts sont refusés.
    const url = /^(https?:|mailto:|tel:)/i.test(raw) ? raw : /^[a-z][a-z0-9+.-]*:/i.test(raw) ? "" : `https://${raw}`;
    if (!url) {
      toast({ title: "Lien non valide", description: "Utilisez une adresse http(s), mailto: ou tel:.", variant: "destructive" });
      return;
    }
    execCmd("createLink", url);
  };

  const insertHR = () => {
    execCmd("insertHTML", '<hr style="border:none;border-top:1px solid #ddd;margin:16px 0;" />');
  };

  const insertTable = () => {
    const rows = Math.min(12, Math.max(1, tableRows || 1));
    const cols = Math.min(8, Math.max(1, tableCols || 1));
    const cells = Array.from({ length: rows }, (_, row) =>
      `<tr>${Array.from({ length: cols }, (_, col) => `<td style="border:1px solid #ddd;padding:8px;min-width:72px;">Cellule ${row + 1}-${col + 1}</td>`).join("")}</tr>`
    ).join("");
    execCmd("insertHTML", `<table style="width:100%;border-collapse:collapse;margin:12px 0;"><tbody>${cells}</tbody></table><p><br></p>`);
    setShowTablePicker(false);
  };

  const insertEmoji = (emoji: string) => {
    execCmd("insertText", emoji);
    setShowEmoji(false);
  };

  const toggleCodeView = () => {
    if (!editorRef.current) return;
    const isCode = editorRef.current.getAttribute("data-code-view") === "true";
    if (isCode) {
      editorRef.current.innerHTML = editorRef.current.innerText;
      editorRef.current.setAttribute("data-code-view", "false");
    } else {
      editorRef.current.innerText = editorRef.current.innerHTML;
      editorRef.current.setAttribute("data-code-view", "true");
    }
  };

  const insertSpecialChar = (char: string) => {
    execCmd("insertText", char);
    setShowSymbol(false);
  };

  const handleEditorInput = () => {
    if (editorRef.current) {
      // En vue « code source », la zone contient le HTML écrit en texte : on enregistre ce texte, pas son échappement
      // (« &lt;p&gt; »), qui aurait été publié tel quel sur la fiche.
      const inCodeView = editorRef.current.getAttribute("data-code-view") === "true";
      const html = inCodeView ? editorRef.current.innerText : editorRef.current.innerHTML;
      setProduct(prev => ({ ...prev, description: html }));
      saveSelection();
      refreshActiveFormats();
    }
  };

  // Handle Enter key properly - ensure default browser behavior works
  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      // Let default contentEditable behavior handle Enter (insert <div> or <br>)
      // Don't preventDefault - this is the fix for the spacing issue
      e.stopPropagation();
    }
  };

  // Même ordre que la boutique : l'image principale d'abord, puis l'ordre d'affichage. Trier sur l'ordre seul pouvait
  // placer en tête une image qui n'était pas la principale, avec deux pastilles « Principal » à l'écran.
  const sortExistingImages = (images: ProductImage[]) =>
    images.slice().sort((a, b) => {
      if (!!a.is_primary !== !!b.is_primary) return a.is_primary ? -1 : 1;
      return (a.display_order ?? 0) - (b.display_order ?? 0);
    });

  const allImages = [
    ...sortExistingImages(existingImages)
      .map(img => ({ type: "existing" as const, ...img })),
    ...newImages.map((pending, idx) => ({
      type: "new" as const,
      id: pending.id,
      image_url: pending.previewUrl,
      file: pending.file,
      // For a brand-new product, the first pending image is already treated as
      // the future primary image. This gives immediate feedback before the DB
      // row exists; on save, files are uploaded in this same order.
      is_primary: existingImages.length === 0 && idx === 0,
    })),
  ];

  const isGifUrl = (url: string) => /\.gif(\?|$)/i.test(url);
  const isGifItem = (img: typeof allImages[number]) =>
    img.type === "new" ? (img as any).file?.type === "image/gif" || isGifUrl((img as any).file?.name || "") : isGifUrl(img.image_url);

  const handleProductImageFiles = useCallback(async (incoming: FileList | File[] | null) => {
    if (!incoming || incoming.length === 0) return;
    const arr = Array.from(incoming);
    setValidatingImages(true);
    try {
      const accepted: File[] = [];
      const rejected: string[] = [];
      let compressedCount = 0;
      let savedBytes = 0;
      let uploadedCount = 0;

      for (const f of arr) {
        const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"];
        if (f.type && !allowed.includes(f.type)) {
          rejected.push(`${f.name} : format non supporté. Importez JPG, PNG, WEBP ou GIF de moins de 2 Mo.`);
          continue;
        }
        try {
          const prepared = await prepareImageForUpload(f);
          if (!prepared.ok) {
            rejected.push(`${f.name} (${prepared.reason})`);
            continue;
          }
          if (prepared.wasCompressed) {
            compressedCount++;
            savedBytes += Math.max(0, prepared.originalSize - prepared.finalSize);
          }
          if (onUploadImage) {
            const uploaded = await onUploadImage(prepared.file);
            if (uploaded === false) {
              rejected.push(`${f.name} (téléversement impossible)`);
              continue;
            }
            uploadedCount++;
          } else {
            accepted.push(prepared.file);
          }
        } catch {
          rejected.push(`${f.name} (lecture impossible)`);
        }
      }

      if (accepted.length > 0) {
        setNewImages(prev => [...prev, ...accepted.map(addPendingImage)]);
      }
      if (accepted.length > 0 || uploadedCount > 0) {
        const totalAdded = accepted.length + uploadedCount;
        toast({
          title: `${totalAdded} image(s) ajoutée(s)`,
          description: uploadedCount > 0
            ? `${uploadedCount} sauvegardée(s) automatiquement.${compressedCount > 0 ? ` ${compressedCount} compressée(s) sous 2 Mo (${formatSize(savedBytes)} économisés).` : ""}`
            : compressedCount > 0
              ? `${compressedCount} compressée(s) sous 2 Mo (${formatSize(savedBytes)} économisés). Pensez à enregistrer.`
              : "Pensez à enregistrer le produit pour les sauvegarder.",
        });
      }
      if (rejected.length > 0) {
        toast({
          title: `${rejected.length} image(s) non ajoutée(s)`,
          description: rejected.slice(0, 3).join(" · "),
          variant: "destructive",
        });
      }
    } finally {
      setValidatingImages(false);
    }
  }, [onUploadImage, toast, addPendingImage]);

  const appearanceDraftRef = useRef<ProductThemeSettings | null>(null);

  const handleSaveClick = async () => {
    if (localSaving || saving || validatingImages) return;
    setLocalSaving(true);
    try {
      const pendingFiles = newImages.map(img => img.file);
      if (autoSaveTimer.current) {
        clearTimeout(autoSaveTimer.current);
        autoSaveTimer.current = null;
      }
      const result = await onSave(product, pendingFiles);
      // « Tout enregistrer » inclut le thème et les couleurs choisis, sans passer par « Enregistrer l'apparence ».
      const appearance = appearanceDraftRef.current;
      if (result !== false && appearance && appearance.product_id === productId) {
        const saved = await saveProductAppearance(appearance);
        if (!saved.success) toast({ title: "Apparence non enregistrée", description: saved.error || "Réessayez.", variant: "destructive" });
        else if (appearanceDraftRef.current === appearance) appearanceDraftRef.current = null;
      }
      if (result !== false) {
        // Fiche enregistrée en entier : l'enregistrement automatique n'a plus rien à rattraper.
        lastSavedSnapshot.current = snapshotOf(product);
        setAutoSaveState((s) => (s === "pending" || s === "error" ? "idle" : s));
      }
      if (result !== false && pendingFiles.length > 0) {
        setNewImages(prev => {
          prev.forEach(img => URL.revokeObjectURL(img.previewUrl));
          return [];
        });
      }
    } finally {
      setLocalSaving(false);
    }
  };

  const moveImage = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= allImages.length) return;
    const a = allImages[index];
    const b = allImages[target];
    // Swap within "new" group
    if (a.type === "new" && b.type === "new") {
      const i1 = newImages.findIndex(img => img.id === a.id);
      const i2 = newImages.findIndex(img => img.id === b.id);
      if (i1 < 0 || i2 < 0) return;
      setNewImages(prev => {
        const next = [...prev];
        [next[i1], next[i2]] = [next[i2], next[i1]];
        return next;
      });
      return;
    }
    // Swap within "existing" group
    if (a.type === "existing" && b.type === "existing" && onReorderImages) {
      const ordered = sortExistingImages(existingImages).map(i => i.id);
      const ai = ordered.indexOf(a.id);
      const bi = ordered.indexOf(b.id);
      if (ai === -1 || bi === -1) return;
      [ordered[ai], ordered[bi]] = [ordered[bi], ordered[ai]];
      onReorderImages(ordered);
      return;
    }
    // Cross-group: not supported (would mix saved + unsaved). Toast hint.
    toast({
      title: "Enregistrez d'abord",
      description: "Pour réordonner entre images existantes et nouvelles, enregistrez le produit puis réessayez.",
    });
  };

  const shopUrl = shopSlug ? `/shop/${shopSlug}` : null;
  const canViewInShop = shopActivated && shopPublished && shopUrl;
  const savedProductSlug = initialData?.slug ? toProductSlug(initialData.slug) : "";
  const shareableSlug = toProductSlug(product.slug || product.name);
  const liveProductUrl =
    shopSlug && productId && shopActivated && shopPublished && product.is_published
      ? `/shop/${shopSlug}/product?product=${productId}`
      : null;

  const previewImages = allImages.map((img) => ({ id: img.id, image_url: img.image_url }));

  const PreviewSheet = ({ trigger }: { trigger: React.ReactNode }) => (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-[720px] p-0 flex flex-col h-full">
        <SheetHeader className="px-4 py-3 border-b shrink-0">
          <SheetTitle>Aperçu live de la fiche produit</SheetTitle>
        </SheetHeader>
        <div className="flex-1 min-h-0 overflow-y-auto">
          <ProductLivePreview
            name={product.name}
            shortDescription={product.short_description}
            description={product.description}
            price={product.price}
            compareAtPrice={product.compare_at_price}
            category={product.category}
            stock={product.stock_quantity}
            images={previewImages}
          />
        </div>
      </SheetContent>
    </Sheet>
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Top Bar */}
      <div ref={topBarRef} className="sticky top-0 z-30 bg-card border-b">
        <div className="flex items-center justify-between gap-2 px-3 md:px-6 h-14">
          <div className="flex items-center gap-2 min-w-0">
            <Button variant="ghost" size="icon" onClick={handleBack} className="h-9 w-9 shrink-0" aria-label="Retour">
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="min-w-0">
              <h1 className="font-bold text-xs sm:text-sm md:text-lg truncate">
                {isEditing ? "Modifier le produit" : "Créer un produit"}
              </h1>
              {isEditing && (
                <p className="text-[11px] leading-none mt-0.5 hidden sm:block">
                  {autoSaveState === "saving" && <span className="text-muted-foreground">Sauvegarde…</span>}
                  {autoSaveState === "pending" && <span className="text-muted-foreground">Modifications non sauvegardées…</span>}
                  {autoSaveState === "saved" && <span className="text-green-600">✓ Sauvegardé automatiquement</span>}
                  {autoSaveState === "error" && <span className="text-destructive">Erreur de sauvegarde auto</span>}
                  {autoSaveState === "idle" && <span className="text-muted-foreground">Sauvegarde automatique activée</span>}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <PreviewSheet
              trigger={
                <Button variant="outline" size="sm" className="gap-1.5 h-9 px-2.5">
                  <Eye className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Aperçu live</span>
                </Button>
              }
            />
            <Button
              size="sm"
              className="gap-1.5 bg-pink-500 hover:bg-pink-600 text-white h-9 px-3"
              onClick={handleSaveClick}
              disabled={(!product.name && !product.short_description) || saving || localSaving || validatingImages}
            >
              {saving || localSaving ? (
                <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{saving || localSaving ? "…" : isEditing ? <><span className="hidden sm:inline">Tout enregistrer</span><span className="sm:hidden">Enregistrer</span></> : "Ajouter"}</span>
            </Button>
          </div>
        </div>
        {isEditing && (
          <div className="sm:hidden px-3 pb-1.5 text-[11px]">
            {autoSaveState === "saving" && <span className="text-muted-foreground">Sauvegarde en cours…</span>}
            {autoSaveState === "pending" && <span className="text-muted-foreground">Modifications non sauvegardées…</span>}
            {autoSaveState === "saved" && <span className="text-green-600">✓ Sauvegardé automatiquement</span>}
            {autoSaveState === "error" && <span className="text-destructive">Erreur de sauvegarde auto · utilisez "Tout enregistrer"</span>}
            {autoSaveState === "idle" && <span className="text-muted-foreground">Sauvegarde automatique activée</span>}
          </div>
        )}
        <div className="px-3 md:px-6 pb-2 flex items-center gap-1">
          <button type="button" onClick={() => setEditorMode("assistant")} className={`px-3 py-1 text-xs rounded-md font-semibold transition-colors ${editorMode === "assistant" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/70"}`}>✨ Assistant guidé</button>
          <button type="button" onClick={() => setEditorMode("expert")} className={`px-3 py-1 text-xs rounded-md font-semibold transition-colors ${editorMode === "expert" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/70"}`}>⚙️ Mode Expert</button>
        </div>
      </div>

      {editorMode === "assistant" && (
        <ProductWizard
          product={product}
          setProduct={setProduct}
          newImages={newImages}
          existingImages={existingImages}
          onAddImages={(files) => handleProductImageFiles(files)}
          onRemovePending={removePendingImage}
          onDeleteExisting={onDeleteImage}
          onSwitchToExpert={() => setEditorMode("expert")}
          onSave={handleSaveClick}
          saving={!!saving || localSaving || validatingImages}
          currency="FCFA"
          isEditing={isEditing}
        />
      )}

      {/* Content */}
      <div className={`bg-muted/10 min-h-screen ${editorMode === "assistant" ? "hidden" : ""}`}>
        <div className="max-w-[1200px] mx-auto flex flex-col lg:flex-row gap-6 lg:gap-8 p-4 md:p-6 lg:p-8">
          {/* Main Editor */}
          <div className="flex-1 space-y-6">
            {/* Product URL */}
            <div className="flex items-center gap-2 text-sm text-muted-foreground bg-card border shadow-sm rounded-xl px-4 py-3">
              <LinkIcon className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">
                {shopSlug
                  ? `https://ecomfy.cloud/shop/${shopSlug}/p/${shareableSlug || "…"}`
                  : "Le lien du produit s'affiche une fois la boutique créée"}
              </span>
            </div>



          {/* Short Description */}
          <div className="bg-card border shadow-sm rounded-xl p-5 space-y-3">
            <Label className="text-base font-semibold">Courte description du produit</Label>
            <Input
              value={product.short_description}
              onChange={(e) => setProduct({ ...product, short_description: e.target.value })}
              placeholder="Résumé court du produit"
              className="h-11 bg-background focus-visible:ring-primary"
            />
          </div>

          {/* Rich Text Editor */}
          {/* Pas d'overflow-hidden ici : il ferait de la carte le conteneur de défilement et la barre d'outils ne se collerait plus. */}
          <div className="bg-card border shadow-sm rounded-xl flex flex-col">
            <div className="px-5 py-4 border-b bg-muted/5 rounded-t-xl">
              <Label className="text-base font-semibold">Description complète</Label>
            </div>
            <div className="relative">
              {/* Barre d'outils (2 lignes) toujours visible au défilement, sous l'en-tête de la page */}
              <div className="sticky z-20 bg-card" style={{ top: topBarHeight }}>
              {/* Toolbar Row 1 */}
              <div className="bg-muted/30 backdrop-blur-md border-b px-3 py-2 flex flex-wrap items-center gap-1">
                {/* Fullscreen placeholder */}
                <ToolbarButton icon={<div className="h-3.5 w-3.5 border border-current rounded-sm" />} onClick={() => {}} title="Plein écran" />
                <ToolbarDivider />

                {/* Text formatting */}
                <ToolbarButton icon={<Bold className="h-3.5 w-3.5" />} onClick={() => execCmd("bold")} title="Gras" active={activeFmt.bold} />
                <ToolbarButton icon={<Italic className="h-3.5 w-3.5" />} onClick={() => execCmd("italic")} title="Italique" active={activeFmt.italic} />
                <ToolbarButton icon={<Underline className="h-3.5 w-3.5" />} onClick={() => execCmd("underline")} title="Souligné" active={activeFmt.underline} />
                <ToolbarButton icon={<Strikethrough className="h-3.5 w-3.5" />} onClick={() => execCmd("strikethrough")} title="Barré" active={activeFmt.strike} />
                <ToolbarDivider />

                {/* Font size */}
                <div className="sm:relative">
                  <ToolbarButton icon={<span className="text-[10px] font-bold">{currentFontSize}</span>} onClick={() => { closeAllDropdowns(); setShowFontSize(!showFontSize); }} title="Taille du texte" hasDropdown />
                  {showFontSize && (
                    <div className="absolute top-full left-0 mt-1 bg-popover border rounded-lg shadow-lg z-50 p-1 min-w-[168px] max-h-[240px] overflow-y-auto max-sm:left-2 max-sm:right-2 max-sm:min-w-0">
                      {FONT_SIZE_PRESETS.map(({ size, label, hint }) => (
                          <button key={size} type="button" className={`w-full text-left px-3 py-2 rounded-md transition-colors ${currentFontSize === size ? "bg-primary/10 text-primary" : "hover:bg-muted"}`}
                          onPointerDown={(e) => { e.preventDefault(); applyFontSize(size); setShowFontSize(false); }}>
                          <span className="flex items-center justify-between gap-3">
                            <span className="font-medium text-sm">{label}</span>
                            <span className="text-xs text-muted-foreground">{size}px</span>
                          </span>
                          <span className="block text-[11px] text-muted-foreground">{hint}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Text color */}
                <div className="sm:relative">
                  <ToolbarButton icon={<div className="flex flex-col items-center"><span className="text-[10px] font-bold leading-none">A</span><div className="w-3 h-0.5 bg-red-500 rounded-full mt-0.5" /></div>} onClick={() => { closeAllDropdowns(); setShowTextColor(!showTextColor); }} title="Couleur du texte" hasDropdown />
                  {showTextColor && (
                    <div className="absolute top-full left-0 mt-1 bg-popover border rounded-lg shadow-lg z-50 p-2 w-[180px] max-sm:left-2 max-sm:right-2 max-sm:w-auto">
                      <div className="grid grid-cols-6 gap-1">
                        {COLORS.map(color => (
                          <button key={color} type="button" className="w-6 h-6 rounded border border-border hover:scale-110 transition-transform"
                            style={{ backgroundColor: color }}
                            onMouseDown={(e) => { e.preventDefault(); execCmd("foreColor", color); setShowTextColor(false); }} />
                        ))}
                      </div>
                      <input type="color" className="w-full h-7 mt-2 cursor-pointer rounded" onChange={(e) => { execCmd("foreColor", e.target.value); setShowTextColor(false); }} />
                    </div>
                  )}
                </div>

                {/* Background color / highlighter */}
                <div className="sm:relative">
                  <ToolbarButton icon={<div className="flex flex-col items-center"><span className="text-[10px] font-bold leading-none">A</span><div className="w-3 h-1 bg-yellow-400 rounded-sm mt-0.5" /></div>} onClick={() => { closeAllDropdowns(); setShowBgColor(!showBgColor); }} title="Surligneur" hasDropdown />
                  {showBgColor && (
                    <div className="absolute top-full left-0 mt-1 bg-popover border rounded-lg shadow-lg z-50 p-2 w-[180px] max-sm:left-2 max-sm:right-2 max-sm:w-auto">
                      <div className="grid grid-cols-6 gap-1">
                        {COLORS.map(color => (
                          <button key={color} type="button" className="w-6 h-6 rounded border border-border hover:scale-110 transition-transform"
                            style={{ backgroundColor: color }}
                            onMouseDown={(e) => { e.preventDefault(); execCmd("hiliteColor", color); setShowBgColor(false); }} />
                        ))}
                      </div>
                      <input type="color" className="w-full h-7 mt-2 cursor-pointer rounded" onChange={(e) => { execCmd("hiliteColor", e.target.value); setShowBgColor(false); }} />
                    </div>
                  )}
                </div>

                {/* Eraser - remove formatting */}
                <ToolbarButton icon={<Palette className="h-3.5 w-3.5" />} onClick={() => execCmd("removeFormat")} title="Supprimer le formatage" />
                <ToolbarDivider />

                {/* Paragraph / Heading */}
                <ToolbarButton icon={<span className="text-[10px] font-bold">¶</span>} onClick={() => execCmd("formatBlock", "<p>")} title="Paragraphe" hasDropdown />

                {/* Alignment */}
                <ToolbarButton icon={<AlignLeft className="h-3.5 w-3.5" />} onClick={() => execCmd("justifyLeft")} title="Aligner à gauche" hasDropdown />
                <ToolbarDivider />

                {/* Lists */}
                <ToolbarButton icon={<ListOrdered className="h-3.5 w-3.5" />} onClick={() => execCmd("insertOrderedList")} title="Liste numérotée" active={activeFmt.ordered} />
                <ToolbarButton icon={<List className="h-3.5 w-3.5" />} onClick={() => execCmd("insertUnorderedList")} title="Liste à puces" active={activeFmt.unordered} />
                <ToolbarDivider />

                {/* Alignment group */}
                <ToolbarButton icon={<AlignCenter className="h-3.5 w-3.5" />} onClick={() => execCmd("justifyCenter")} title="Centrer" />
                <ToolbarButton icon={<AlignRight className="h-3.5 w-3.5" />} onClick={() => execCmd("justifyRight")} title="Aligner à droite" />
                <ToolbarButton icon={<AlignJustify className="h-3.5 w-3.5" />} onClick={() => execCmd("justifyFull")} title="Justifier" />
                <ToolbarDivider />

                {/* Link, Table, Emoji, Special char */}
                <ToolbarButton icon={<LinkIcon className="h-3.5 w-3.5" />} onClick={insertLink} title="Insérer un lien" />
                <div className="sm:relative">
                  <ToolbarButton icon={<Table className="h-3.5 w-3.5" />} onClick={() => { closeAllDropdowns(); setShowTablePicker(!showTablePicker); }} title="Insérer un tableau" hasDropdown />
                  {showTablePicker && (
                    <div className="absolute top-full right-0 mt-1 bg-popover border rounded-lg shadow-lg z-50 p-3 w-[230px] space-y-3 max-sm:left-2 max-sm:right-2 max-sm:w-auto">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <Label className="text-xs">Lignes</Label>
                          <Input type="number" min={1} max={12} value={tableRows} onChange={(e) => setTableRows(Number(e.target.value))} className="h-8" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Colonnes</Label>
                          <Input type="number" min={1} max={8} value={tableCols} onChange={(e) => setTableCols(Number(e.target.value))} className="h-8" />
                        </div>
                      </div>
                      <Button type="button" size="sm" className="w-full" onMouseDown={(e) => e.preventDefault()} onClick={insertTable}>Insérer le tableau</Button>
                    </div>
                  )}
                </div>
                <div className="sm:relative">
                  <ToolbarButton icon={<Smile className="h-3.5 w-3.5" />} onClick={() => { closeAllDropdowns(); setShowEmoji(!showEmoji); }} title="Émojis" />
                  {showEmoji && (
                    <div className="absolute top-full right-0 mt-1 bg-popover border rounded-lg shadow-lg z-50 p-2 w-[260px] max-sm:left-2 max-sm:right-2 max-sm:w-auto">
                      <div className="grid grid-cols-8 gap-1">
                        {EMOJIS.map(emoji => (
                          <button key={emoji} type="button" className="h-8 w-8 flex items-center justify-center hover:bg-muted rounded text-lg"
                            onMouseDown={(e) => { e.preventDefault(); insertEmoji(emoji); }}>
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <div className="sm:relative">
                  <ToolbarButton icon={<span className="text-[11px] font-serif">Ω</span>} onClick={() => { closeAllDropdowns(); setShowSymbol(!showSymbol); }} title="Symboles & caractères spéciaux" hasDropdown />
                  {showSymbol && (
                    <div className="absolute top-full right-0 mt-1 bg-popover border rounded-lg shadow-lg z-50 p-2 w-[280px] max-h-[260px] overflow-y-auto max-sm:left-2 max-sm:right-2 max-sm:w-auto">
                      <div className="grid grid-cols-8 gap-1">
                        {SYMBOLS.map((symbol, index) => (
                          <button key={`${symbol}-${index}`} type="button" className="h-8 w-8 flex items-center justify-center hover:bg-muted rounded text-base"
                            onMouseDown={(e) => { e.preventDefault(); insertSpecialChar(symbol); }}>
                            {symbol}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Toolbar Row 2 */}
              <div className="bg-muted/30 border-b px-2 py-1.5 flex flex-wrap items-center gap-0.5">
                {/* Horizontal rule */}
                <ToolbarButton icon={<Minus className="h-3.5 w-3.5" />} onClick={insertHR} title="Ligne horizontale" />
                {/* Code view */}
                <ToolbarButton icon={<Code className="h-3.5 w-3.5" />} onClick={toggleCodeView} title="Code source" />
                {/* Undo / Redo */}
                <ToolbarButton icon={<Undo className="h-3.5 w-3.5" />} onClick={() => execCmd("undo")} title="Annuler" />
                <ToolbarButton icon={<Redo className="h-3.5 w-3.5" />} onClick={() => execCmd("redo")} title="Rétablir" />
                <ToolbarDivider />
                {/* Image & Video */}
                <ToolbarButton icon={<ImageIcon className="h-3.5 w-3.5" />} onClick={insertImage} title="Insérer une image" />
                <ToolbarButton icon={<Video className="h-3.5 w-3.5" />} onClick={insertVideo} title="Insérer une vidéo" />
              </div>
              </div>

              {/* Editor Area (isolate : la barre d'images flottante reste sous la barre d'outils collée) */}
              <div className="relative isolate bg-background rounded-b-xl">
                {/* Image Toolbar */}
                {selectedEditorImage && imageToolbar && (
                  <div 
                    className="absolute z-50 flex items-center gap-1 bg-popover border rounded-lg shadow-lg p-1.5"
                    style={{ top: Math.max(0, imageToolbar.top), left: imageToolbar.left }}
                  >
                    <button type="button" onClick={() => resizeImage("25%")} className="px-2 py-1 text-xs rounded hover:bg-muted" title="25%">25%</button>
                    <button type="button" onClick={() => resizeImage("50%")} className="px-2 py-1 text-xs rounded hover:bg-muted" title="50%">50%</button>
                    <button type="button" onClick={() => resizeImage("75%")} className="px-2 py-1 text-xs rounded hover:bg-muted" title="75%">75%</button>
                    <button type="button" onClick={() => resizeImage("100%")} className="px-2 py-1 text-xs rounded hover:bg-muted" title="100%">100%</button>
                    <div className="w-px h-5 bg-border mx-0.5" />
                    <button type="button" onClick={() => alignImage("left")} className="p-1 rounded hover:bg-muted" title="Gauche"><AlignLeft className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => alignImage("center")} className="p-1 rounded hover:bg-muted" title="Centre"><AlignCenter className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => alignImage("right")} className="p-1 rounded hover:bg-muted" title="Droite"><AlignRight className="h-3.5 w-3.5" /></button>
                    <div className="w-px h-5 bg-border mx-0.5" />
                    <button type="button" onClick={deleteEditorImage} className="p-1 rounded hover:bg-destructive/10 text-destructive" title="Supprimer"><X className="h-3.5 w-3.5" /></button>
                  </div>
                )}
                <div
                  ref={editorRef}
                  contentEditable
                  className="min-h-[400px] p-5 sm:p-6 text-sm focus:outline-none [&>*]:mb-3 prose max-w-none"
                  style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}
                  onInput={handleEditorInput}
                  onKeyDown={handleEditorKeyDown}
                  onPaste={handleEditorPaste}
                  onClick={handleEditorClick}
                  suppressContentEditableWarning
                  data-code-view="false"
                />
              </div>
            </div>
          </div>

          {/* Témoignages Audio & Apparence */}
          {isEditing && productId && shop?.id && (
            <>
              <CollapsibleSection title="Fichiers à vendre (produit numérique)" icon={<FileDown className="h-5 w-5" />} defaultOpen={product.is_digital}>
                <DigitalFilesManager productId={productId} shopId={shop.id} isDigital={!!product.is_digital} />
              </CollapsibleSection>

              <CollapsibleSection title="Témoignages audio" icon={<Mic className="h-5 w-5" />} defaultOpen={false}>
                <ProductAudioManager productId={productId} shopId={shop.id} />
              </CollapsibleSection>

              <CollapsibleSection title="Thème & Apparence" icon={<PaletteIcon className="h-5 w-5" />} defaultOpen={false}>
                <ProductAppearancePanel
                  productId={productId}
                  shopId={shop.id}
                  shopSlug={shopSlug}
                  productSlug={savedProductSlug || product.slug || undefined}
                  draftRef={appearanceDraftRef}
                />
              </CollapsibleSection>
            </>
          )}

          {/* Tarification */}
          <CollapsibleSection title="Tarification" icon={<DollarSign className="h-5 w-5" />} defaultOpen>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div className="space-y-2">
                <Label className="text-sm">Prix</Label>
                <Input type="number" value={product.price || ""} onChange={(e) => setProduct({ ...product, price: Number(e.target.value) })} placeholder="0" className="h-11" />
              </div>
              <div className="space-y-2">
                <Label className="text-sm text-muted-foreground">Comparer au prix (Ancien prix)</Label>
                <Input type="number" value={product.compare_at_price || ""} onChange={(e) => setProduct({ ...product, compare_at_price: Number(e.target.value) })} placeholder="0" className="h-11 border-dashed" />
              </div>
              <div className="space-y-2">
                <Label className="text-sm">Prix de revient <span className="text-xs font-normal text-muted-foreground">(calcul de marge, non enregistré)</span></Label>
                <Input type="number" value={costPrice || ""} onChange={(e) => setCostPrice(Number(e.target.value))} placeholder="0" className="h-11" />
              </div>
            </div>
            {product.compare_at_price > 0 && product.price > 0 && product.compare_at_price > product.price && (
              <p className="text-xs text-green-600 mt-2">-{Math.round((1 - product.price / product.compare_at_price) * 100)}% de réduction</p>
            )}
            {costPrice > 0 && product.price > 0 && (
              <p className="text-xs text-blue-600 mt-1">Marge : {Math.round(((product.price - costPrice) / product.price) * 100)}% ({product.price - costPrice} bénéfice)</p>
            )}
          </CollapsibleSection>

          {/* Images */}
          <CollapsibleSection title="Images" icon={<ImageIcon className="h-4 w-4" />} defaultOpen>
            <div className="space-y-3">
              <div className="flex items-start gap-2 bg-blue-50 dark:bg-blue-900/20 rounded-lg px-3 py-2">
                <div className="text-blue-600 text-xs">ℹ️ Recommandation : utilisez une même taille/résolution de qualité. Le produit sera affiché avec la taille de 800x800</div>
              </div>
              {allImages.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-3">
                  {allImages.map((img, idx) => (
                    <div key={img.id} className="relative group aspect-square rounded-lg overflow-hidden border bg-muted">
                      <img src={img.image_url} alt="" className="h-full w-full object-cover" />
                      {isGifItem(img) && (
                        <span className="absolute top-1 left-1 text-[9px] font-bold tracking-wide bg-primary text-primary-foreground px-1.5 py-0.5 rounded shadow">
                          GIF
                        </span>
                      )}
                      {(img.is_primary || (idx === 0 && !allImages.some(i => i.is_primary))) && (
                        <span className="absolute top-1 left-1 text-[9px] font-bold tracking-wide bg-green-600 text-white px-1.5 py-0.5 rounded shadow">
                          Principal
                        </span>
                      )}
                      <span className="absolute bottom-1 left-1 text-[9px] font-bold bg-black/60 text-white px-1.5 py-0.5 rounded">
                        {idx + 1}
                      </span>
                      <div className="absolute bottom-1 right-1 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          title="Déplacer avant"
                          onClick={() => moveImage(idx, -1)}
                          disabled={idx === 0}
                          className="h-6 w-6 bg-background/90 text-foreground border rounded flex items-center justify-center shadow disabled:opacity-30 disabled:cursor-not-allowed hover:bg-background"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Déplacer après"
                          onClick={() => moveImage(idx, 1)}
                          disabled={idx === allImages.length - 1}
                          className="h-6 w-6 bg-background/90 text-foreground border rounded flex items-center justify-center shadow disabled:opacity-30 disabled:cursor-not-allowed hover:bg-background"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          title="Télécharger"
                          onClick={async () => {
                            try {
                              const res = await fetch(img.image_url, { mode: "cors" });
                              const blob = await res.blob();
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement("a");
                              const ext = (blob.type.split("/")[1] || "png").split(";")[0];
                              a.href = url;
                              a.download = `image-${idx + 1}-${Date.now()}.${ext}`;
                              document.body.appendChild(a);
                              a.click();
                              a.remove();
                              setTimeout(() => URL.revokeObjectURL(url), 1000);
                            } catch {
                              const a = document.createElement("a");
                              a.href = img.image_url;
                              a.download = `image-${idx + 1}.png`;
                              a.target = "_blank";
                              a.rel = "noopener";
                              document.body.appendChild(a);
                              a.click();
                              a.remove();
                            }
                          }}
                          className="h-6 w-6 bg-background/90 text-foreground border rounded flex items-center justify-center shadow hover:bg-background"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                        {img.type === "existing" && onSetPrimaryImage && !img.is_primary && (
                          <button
                            type="button"
                            title="Définir comme image principale"
                            onClick={() => onSetPrimaryImage(img.id)}
                            className="h-6 px-1.5 bg-background/90 text-foreground border rounded text-[10px] font-medium shadow hover:bg-background"
                          >
                            Principal
                          </button>
                        )}
                        {img.type === "new" && existingImages.length === 0 && idx !== 0 && (
                          <button
                            type="button"
                            title="Définir comme image principale"
                            onClick={() => {
                              setNewImages(prev => {
                                const selected = prev.find(p => p.id === img.id);
                                if (!selected) return prev;
                                return [selected, ...prev.filter(p => p.id !== img.id)];
                              });
                            }}
                            className="h-6 px-1.5 bg-background/90 text-foreground border rounded text-[10px] font-medium shadow hover:bg-background"
                          >
                            Principal
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        title="Supprimer"
                        onClick={() => {
                          if (img.type === "existing" && onDeleteImage) {
                            if (confirm("Supprimer cette image définitivement ?")) onDeleteImage(img.id);
                          } else {
                            removePendingImage(img.id);
                          }
                        }}
                        className="absolute top-1 right-1 h-6 w-6 bg-destructive text-destructive-foreground rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity shadow"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <input
                id="product-images-upload"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,image/jpg"
                multiple
                className="hidden"
                onChange={async (e) => {
                  e.stopPropagation();
                  const files = e.target.files;
                  if (files && files.length > 0) {
                    await handleProductImageFiles(files);
                  }
                  e.target.value = "";
                }}
              />
              <label htmlFor="product-images-upload" className="cursor-pointer block">
                <div
                  className="border-2 border-dashed rounded-lg p-8 text-center hover:border-primary/50 transition-colors"
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={async (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                      await handleProductImageFiles(e.dataTransfer.files);
                    }
                  }}
                >
                  {validatingImages ? (
                    <Loader2 className="h-8 w-8 mx-auto text-primary mb-2 animate-spin" />
                  ) : (
                    <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                  )}
                  <p className="text-sm font-medium">
                    {validatingImages ? "Vérification en cours…" : "Cliquez ou glissez vos images ici"}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Ecomfy accepte les images JPG, PNG, WEBP ou GIF de moins de 2 Mo.
                  </p>
                </div>
              </label>
              {allImages.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => document.getElementById("product-images-upload")?.click()}
                >
                  <Plus className="h-4 w-4" />
                  Ajouter d'autres images
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className="w-full gap-2"
                onClick={() => setAiOpen(true)}
              >
                <ImageIcon className="h-4 w-4" />
                Générer un visuel produit (IA)
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full gap-2"
                onClick={() => setGifOpen(true)}
              >
                <Film className="h-4 w-4" />
                Créer un GIF animé du produit
              </Button>
              <p className="text-[11px] text-muted-foreground -mt-1">
                Astuce : importez 2 à 6 photos (différents angles, couleurs ou usages) pour obtenir un GIF qui valorise votre produit.
              </p>
            </div>
          </CollapsibleSection>

          {/* Vidéos Shorts & Témoignages (30s max) */}
          <CollapsibleSection title="Vidéos Shorts & Témoignages (30s max)" icon={<Video className="h-4 w-4" />} defaultOpen>
            <ProductShortVideosManager
              videos={product.videos || []}
              onChangeVideos={(updatedVideos) => setProduct((prev) => ({ ...prev, videos: updatedVideos }))}
              sectionTitle={videoSectionTitle}
              sectionSubtitle={videoSectionSubtitle}
              onChangeTitle={(title) => {
                setVideoSectionTitle(title);
                if (productId && shop?.id) {
                  saveProductVideos(productId, shop.id, product.videos || [], {
                    section_title: title,
                    section_subtitle: videoSectionSubtitle,
                  });
                }
              }}
              onChangeSubtitle={(sub) => {
                setVideoSectionSubtitle(sub);
                if (productId && shop?.id) {
                  saveProductVideos(productId, shop.id, product.videos || [], {
                    section_title: videoSectionTitle,
                    section_subtitle: sub,
                  });
                }
              }}
              productId={productId}
              shopId={shop?.id}
            />
          </CollapsibleSection>

          {/* Variantes produit (taille, couleur...) */}
          <CollapsibleSection title="Variantes produit (taille, couleur...)" icon={<Tag className="h-4 w-4" />} defaultOpen>
            <div className="space-y-4">
              <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-xl p-3.5 space-y-1.5 text-xs text-emerald-900 dark:text-emerald-200">
                <p className="font-bold flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  ✨ NOUVEAU : Sélecteur Intelligent de Tailles & Couleurs
                </p>
                <p className="leading-relaxed opacity-90">
                  Saisissez vos options sur une seule ligne ! Ecomfy génère automatiquement des boutons horizontaux cliquables pour l'acheteur :
                </p>
                <ul className="list-disc list-inside space-y-1 font-mono text-[11px] bg-white/70 dark:bg-black/30 p-2 rounded-lg border border-emerald-200/60">
                  <li><strong className="text-gray-900 dark:text-white">Liste horizontale simple :</strong> <span className="text-emerald-700 dark:text-emerald-400">S, M, L, XL, 2XL, 3XL</span></li>
                  <li><strong className="text-gray-900 dark:text-white">Couleurs + Tailles :</strong> <span className="text-emerald-700 dark:text-emerald-400">Blanc (S, M, L, XL), Noir (S, M, L, XL, 2XL)</span></li>
                </ul>
              </div>

              <div className="space-y-3">
                {(product.variants || []).map((group, gIdx) => (
                  <div key={gIdx} className="p-3.5 rounded-xl border bg-muted/20 space-y-2.5 shadow-sm">
                    <div className="flex items-center gap-2">
                      <Input
                        value={group.name}
                        placeholder="Nom (ex: Taille, Couleur, Modèle)"
                        onChange={(e) => {
                          const next = [...(product.variants || [])];
                          next[gIdx] = { ...next[gIdx], name: e.target.value };
                          setProduct({ ...product, variants: next });
                        }}
                        className="h-9 flex-1 font-medium text-sm"
                      />
                      <Button
                        type="button" variant="ghost" size="icon" className="h-9 w-9 text-gray-500 hover:text-red-600"
                        onClick={() => {
                          const next = (product.variants || []).filter((_, i) => i !== gIdx);
                          setProduct({ ...product, variants: next });
                        }}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-semibold text-gray-700">Options (séparées par une virgule)</Label>
                        <div className="flex gap-1.5 text-[11px]">
                          <button
                            type="button"
                            className="text-emerald-600 hover:underline font-medium"
                            onClick={() => {
                              const next = [...(product.variants || [])];
                              next[gIdx] = {
                                name: next[gIdx].name || "Taille",
                                options: ["S", "M", "L", "XL", "2XL", "3XL"],
                              };
                              setProduct({ ...product, variants: next });
                            }}
                          >
                            + Tailles S à 3XL
                          </button>
                          <span>•</span>
                          <button
                            type="button"
                            className="text-emerald-600 hover:underline font-medium"
                            onClick={() => {
                              const next = [...(product.variants || [])];
                              next[gIdx] = {
                                name: next[gIdx].name || "Couleur & Tailles",
                                options: ["Blanc (S, M, L, XL, 2XL)", "Noir (S, M, L, XL, 2XL)", "Rouge (S, M, L, XL)"],
                              };
                              setProduct({ ...product, variants: next });
                            }}
                          >
                            + Couleurs & Tailles
                          </button>
                        </div>
                      </div>
                      <VariantOptionsInput
                        options={group.options}
                        onChange={(options) => {
                          setProduct((prev) => {
                            const next = [...(prev.variants || [])];
                            if (!next[gIdx]) return prev;
                            next[gIdx] = { ...next[gIdx], options };
                            return { ...prev, variants: next };
                          });
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  type="button" variant="outline" size="sm" className="flex-1 gap-1.5 font-bold"
                  onClick={() => setProduct({
                    ...product,
                    variants: [...(product.variants || []), { name: "Taille", options: ["S", "M", "L", "XL", "2XL", "3XL"] }],
                  })}
                >
                  <Plus className="h-4 w-4" /> Ajouter Tailles (S-3XL)
                </Button>
                <Button
                  type="button" variant="outline" size="sm" className="flex-1 gap-1.5 font-bold"
                  onClick={() => setProduct({
                    ...product,
                    variants: [...(product.variants || []), { name: "Couleur & Tailles", options: ["Blanc (S, M, L, XL)", "Noir (S, M, L, XL)"] }],
                  })}
                >
                  <Plus className="h-4 w-4" /> Ajouter Couleur & Tailles
                </Button>
              </div>
            </div>
          </CollapsibleSection>

          {/* Variantes */}
          <CollapsibleSection title="Offres en lot (variantes de prix)" icon={<Layers className="h-4 w-4" />} defaultOpen>
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">
                Proposez des remises selon la quantité (ex: 1 = 7 500, 2 = 10 000, 3 = 16 000). Le client choisit son lot directement sur la fiche produit.
              </p>
              <div className="space-y-1.5 pb-2 border-b">
                <Label className="text-sm font-semibold">Titre personnalisé de la section</Label>
                <Input
                  value={product.bundle_title || ""}
                  placeholder="Offres en lot (ou ex: 🎁 Formules Promo, ⚡ Choisissez votre pack...)"
                  onChange={(e) => setProduct({ ...product, bundle_title: e.target.value })}
                  className="h-10 font-medium"
                />
                <p className="text-[11px] text-muted-foreground">
                  Ce texte apparaîtra au-dessus des options d'offres sur votre fiche produit publique (par défaut : « Offres en lot »).
                </p>
              </div>
              <div className="space-y-2">
                {(product.bundle_offers || []).map((offer, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-end p-2 rounded-lg border bg-muted/20">
                    <div className="col-span-4 space-y-1 sm:col-span-3">
                      <Label className="text-xs">Quantité</Label>
                      <Input
                        type="number" min={1} value={offer.quantity || ""}
                        onChange={(e) => {
                          const next = [...(product.bundle_offers || [])];
                          next[idx] = { ...next[idx], quantity: Number(e.target.value) };
                          setProduct({ ...product, bundle_offers: next });
                        }}
                        className="h-9"
                      />
                    </div>
                    <div className="col-span-6 space-y-1 sm:col-span-4">
                      <Label className="text-xs">Prix total (FCFA)</Label>
                      <Input
                        type="number" min={0} value={offer.price || ""}
                        onChange={(e) => {
                          const next = [...(product.bundle_offers || [])];
                          next[idx] = { ...next[idx], price: Number(e.target.value) };
                          setProduct({ ...product, bundle_offers: next });
                        }}
                        className="h-9"
                      />
                    </div>
                    <div className="col-span-12 order-last space-y-1 sm:col-span-4 sm:order-none">
                      <Label className="text-xs">Libellé (optionnel)</Label>
                      <Input
                        value={offer.label || ""}
                        placeholder="Pack famille…"
                        onChange={(e) => {
                          const next = [...(product.bundle_offers || [])];
                          next[idx] = { ...next[idx], label: e.target.value };
                          setProduct({ ...product, bundle_offers: next });
                        }}
                        className="h-9"
                      />
                    </div>
                    <div className="col-span-2 flex justify-end sm:col-span-1">
                      <Button
                        type="button" variant="ghost" size="icon" className="h-9 w-9"
                        onClick={() => {
                          const next = (product.bundle_offers || []).filter((_, i) => i !== idx);
                          setProduct({ ...product, bundle_offers: next });
                        }}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <Button
                type="button" variant="outline" size="sm" className="w-full gap-1.5"
                onClick={() => setProduct({
                  ...product,
                  bundle_offers: [...(product.bundle_offers || []), { quantity: (product.bundle_offers?.length || 0) + 1, price: 0, label: "" }],
                })}
              >
                <Plus className="h-4 w-4" /> Ajouter une offre
              </Button>
              <div className="space-y-1.5 pt-2 border-t">
                <Label className="text-sm">Emplacement sur la fiche produit</Label>
                <Select
                  value={product.bundle_position || "after_countdown"}
                  onValueChange={(v) => setProduct({ ...product, bundle_position: v })}
                >
                  <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {BUNDLE_POSITIONS.map(p => (
                      <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CollapsibleSection>

          {/* Produits connexes */}
          <CollapsibleSection title="Produits connexes" icon={<Package className="h-4 w-4" />}>
            <div className="text-center py-6 text-muted-foreground">
              <Package className="h-8 w-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm">Associez des produits complémentaires</p>
              <p className="text-xs mt-1">Fonctionnalité bientôt disponible</p>
            </div>
          </CollapsibleSection>

          {/* Mise en page de la fiche */}
          <CollapsibleSection title="Mise en page de la fiche" icon={<Layers className="h-4 w-4" />}>
            <div className="space-y-3">
              <SectionLayoutPanel
                order={normalizeSectionOrder(product.section_order)}
                onChange={(next) => setProduct({ ...product, section_order: next })}
              />
              <Button
                type="button" variant="outline" size="sm" className="w-full"
                onClick={() => {
                  const current = normalizeSectionOrder(product.section_order);
                  setProduct({
                    ...product,
                    section_order: { layout: current.layout, blocks: [...DEFAULT_PRODUCT_BLOCKS] },
                  });
                }}
              >
                Réinitialiser l'ordre par défaut
              </Button>
            </div>
          </CollapsibleSection>

          {/* Checkout */}
          <CollapsibleSection title="Checkout" icon={<ShoppingCart className="h-4 w-4" />}>
            <div className="text-center py-6 text-muted-foreground">
              <ShoppingCart className="h-8 w-8 mx-auto mb-2 opacity-40" />
              <p className="text-sm">Personnalisez le tunnel de paiement</p>
              <p className="text-xs mt-1">Fonctionnalité bientôt disponible</p>
            </div>
          </CollapsibleSection>

          {/* Options avancées */}
          <CollapsibleSection title="Options avancées" icon={<Settings className="h-4 w-4" />}>
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-muted/30">
                <div>
                  <p className="text-sm font-medium">Produit vedette</p>
                  <p className="text-xs text-muted-foreground">Mis en avant sur la page d'accueil</p>
                </div>
                <Switch checked={product.is_featured} onCheckedChange={(v) => setProduct({ ...product, is_featured: v })} />
              </div>
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-muted/30">
                <div>
                  <p className="text-sm font-medium">Produit numérique</p>
                  <p className="text-xs text-muted-foreground">Aucune livraison physique (e-book, formation, service…). Paiement en ligne obligatoire, sans adresse demandée. Après enregistrement, déposez le fichier dans « Fichiers à vendre » : le client le reçoit dès que son paiement est confirmé.</p>
                </div>
                <Switch checked={product.is_digital} onCheckedChange={(v) => setProduct({ ...product, is_digital: v })} />
              </div>
            </div>
          </CollapsibleSection>

          {/* SEO */}
          <CollapsibleSection title="SEO" icon={<BarChart3 className="h-4 w-4" />}>
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="text-sm">Meta titre</Label>
                  <Input
                    value={product.seo_title || ""}
                    onChange={(e) => setProduct({ ...product, seo_title: e.target.value })}
                    placeholder={product.name ? `${product.name} — nom de la boutique` : "Titre pour les moteurs de recherche"}
                    maxLength={120}
                    className="h-10"
                  />
                  <p className="text-xs text-muted-foreground">{(product.seo_title || "").length}/70 caractères recommandés. Vide : le nom du produit est utilisé.</p>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-sm">URL slug</Label>
                  <Input
                    value={product.slug || ""}
                    onChange={(e) =>
                      // Le tiret final est conservé pendant la frappe (sinon « mon-produit » est impossible à écrire) ;
                      // les tirets en bord sont retirés à la sortie du champ.
                      setProduct({
                        ...product,
                        slug: e.target.value
                          .toLowerCase()
                          .normalize("NFD")
                          .replace(/[̀-ͯ]/g, "")
                          .replace(/[^a-z0-9-]+/g, "-")
                          .replace(/-+/g, "-")
                          .replace(/^-/, ""),
                      })
                    }
                    onBlur={() => setProduct((prev) => ({ ...prev, slug: toProductSlug(prev.slug || "") }))}
                    placeholder={product.name ? toProductSlug(product.name) : "mon-produit"}
                    className="h-10"
                  />
                  {shopSlug && (
                    <div className="flex items-center gap-2 mt-1">
                      <p className="text-xs text-muted-foreground truncate">
                        ecomfy.cloud/shop/{shopSlug}/p/{shareableSlug || "mon-produit"}
                      </p>
                      {productId && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={async () => {
                            // Lien lu depuis l'adresse enregistrée : copier un slug pas encore enregistré donnerait un lien mort.
                            const url = savedProductSlug
                              ? `https://ecomfy.cloud/shop/${shopSlug}/p/${savedProductSlug}`
                              : `https://ecomfy.cloud/shop/${shopSlug}/product?product=${productId}`;
                            try {
                              await navigator.clipboard.writeText(url);
                              toast({ title: "Lien copié ✓", description: url });
                            } catch {
                              toast({ title: "Copie impossible", description: url, variant: "destructive" });
                            }
                          }}
                        >
                          Copier
                        </Button>
                      )}
                    </div>
                  )}
                  {savedProductSlug && shareableSlug !== savedProductSlug && (
                    <p className="text-[11px] text-amber-600">
                      Changer l'adresse enregistrée casse les liens déjà partagés (publicités, WhatsApp) : l'ancien lien ne marchera plus.
                    </p>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm">Description meta</Label>
                <Textarea
                  value={product.seo_description || ""}
                  onChange={(e) => setProduct({ ...product, seo_description: e.target.value })}
                  placeholder="Description pour les résultats de recherche"
                  rows={2}
                  maxLength={320}
                />
                <p className="text-xs text-muted-foreground">{(product.seo_description || "").length}/160 caractères recommandés. Vide : le résumé court est utilisé.</p>
              </div>
            </div>
          </CollapsibleSection>
        </div>

        {/* Right Sidebar */}
        <div className="w-full lg:w-[320px] shrink-0 space-y-6">
          {/* Visibility */}
          <div className="bg-card border shadow-sm rounded-xl p-5">
            <h4 className="font-semibold text-base mb-4 flex items-center gap-2">Visibilité</h4>
            <div className="flex items-center justify-between">
              <label className="text-sm text-muted-foreground cursor-pointer flex-1" htmlFor="visibility-switch">
                {product.is_published ? (
                  <span className="flex items-center gap-2 text-emerald-600 font-medium"><div className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" /> Visible en ligne</span>
                ) : (
                  <span className="flex items-center gap-2 font-medium"><div className="h-2 w-2 rounded-full bg-muted-foreground" /> Brouillon</span>
                )}
              </label>
              <Switch id="visibility-switch" checked={product.is_published} onCheckedChange={(v) => setProduct({ ...product, is_published: v })} />
            </div>
          </div>

          {/* Storage & Inventory */}
          <div className="bg-card border shadow-sm rounded-xl p-5 space-y-5">
            <h4 className="font-semibold text-base">Inventaire & Stockage</h4>
            
            <div className="space-y-2">
              <Label className="text-xs font-medium text-muted-foreground">Stock affiché (Compteur marketing / urgence)</Label>
              <Input type="number" value={product.stock_quantity} onChange={(e) => setProduct({ ...product, stock_quantity: Number(e.target.value) })} className="h-10" />
              <p className="text-[11px] text-muted-foreground">
                Nombre d'articles affichés au client pour créer un sentiment d'urgence.
              </p>
            </div>

            {/* Switch: Autoriser les commandes au-delà du stock affiché */}
            <div className="pt-2 border-t space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <Label htmlFor="allow-out-of-stock-switch" className="text-sm font-semibold cursor-pointer">
                    Autoriser les commandes au-delà du stock affiché
                  </Label>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Permet de continuer à recevoir des commandes même lorsque le stock affiché atteint zéro. Idéal pour les campagnes marketing et les produits disponibles sur commande.
                  </p>
                </div>
                <Switch
                  id="allow-out-of-stock-switch"
                  checked={allowOutOfStockOrders}
                  onCheckedChange={handleToggleAllowOutOfStock}
                  className="mt-0.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-2 border-t">
              <div className="space-y-2">
                <Label className="text-xs font-medium text-muted-foreground">SKU</Label>
                <Input value={product.sku} onChange={(e) => setProduct({ ...product, sku: e.target.value })} placeholder="SKU" className="h-10 text-sm" />
              </div>
              <div className="space-y-2">
                <Label className="text-xs font-medium text-muted-foreground">Poids (g)</Label>
                <Input type="number" value={product.weight || ""} onChange={(e) => setProduct({ ...product, weight: Number(e.target.value) })} placeholder="0" className="h-10 text-sm" />
              </div>
            </div>
          </div>

          {/* Category */}
          <div className="bg-card border shadow-sm rounded-xl p-5">
            <h4 className="font-semibold text-base mb-4">Catégorie</h4>
            <Select value={product.category} onValueChange={(v) => setProduct({ ...product, category: v })}>
              <SelectTrigger className="h-10"><SelectValue /></SelectTrigger>
              <SelectContent>
                {CATEGORIES.map(cat => <SelectItem key={cat} value={cat}>{cat}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {/* Name */}
          <div className="bg-card border shadow-sm rounded-xl p-5">
            <h4 className="font-semibold text-base mb-4">Nom du produit</h4>
            <Input value={product.name} onChange={(e) => setProduct({ ...product, name: e.target.value })} placeholder="Nom du produit" className="h-10" />
          </div>

          {/* Vendeur */}
          <div className="bg-card border shadow-sm rounded-xl p-5">
            <h4 className="font-semibold text-base mb-4">Vendeur</h4>
            <div className="flex items-center gap-3 bg-muted/30 rounded-lg px-4 py-3 border">
              <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-sm font-bold text-primary">V</div>
              <span className="font-medium">Propriétaire</span>
            </div>
          </div>
        </div>
      </div>
      </div>

      {/* Bottom Bar */}
      {(canViewInShop || liveProductUrl) && (
        <div className="sticky bottom-0 z-20 bg-card border-t px-3 md:px-6 py-2">
          <div className="flex items-center justify-end gap-2 flex-wrap">
            {canViewInShop && (
              <Button variant="outline" size="sm" className="gap-1.5" asChild>
                <a href={shopUrl} target="_blank" rel="noopener noreferrer">
                  <Store className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Voir en magasin</span>
                </a>
              </Button>
            )}
            {liveProductUrl && (
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 border-green-500 text-green-700 hover:bg-green-50"
                asChild
                title="Ouvrir le lien public partageable"
              >
                <a href={liveProductUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Voir en live</span>
                </a>
              </Button>
            )}
          </div>
        </div>
      )}

      {/* AI Image Generator Dialog */}
      <Dialog open={aiOpen} onOpenChange={setAiOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Générer un visuel produit</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="text-sm">Image de votre produit (optionnel)</Label>
              {aiSourceImage ? (
                <div className="relative rounded-md border bg-muted/30 p-2">
                  <img src={aiSourceImage} alt="Référence produit" className="max-h-40 mx-auto rounded" />
                  <div className="flex items-center justify-between mt-2 text-xs">
                    <span className="truncate text-muted-foreground">{aiSourceFileName}</span>
                    <button
                      type="button"
                      onClick={() => { setAiSourceImage(null); setAiSourceFileName(""); }}
                      className="text-destructive hover:underline"
                      disabled={aiLoading}
                    >
                      Retirer
                    </button>
                  </div>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center gap-1 cursor-pointer rounded-md border-2 border-dashed border-border hover:border-primary/50 hover:bg-muted/30 transition-colors px-3 py-5 text-center">
                  <ImageIcon className="h-5 w-5 text-muted-foreground" />
                  <span className="text-xs font-medium">Importer depuis votre ordinateur</span>
                  <span className="text-[10px] text-muted-foreground">L'IA conservera votre produit et créera la mise en scène</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      e.stopPropagation();
                      handleAiSourceFile(e.target.files?.[0]);
                    }}
                    disabled={aiLoading}
                  />
                </label>
              )}
            </div>
            <div className="space-y-2">
              <Label className="text-sm">{aiSourceImage ? "Instructions pour l'IA" : "Décrivez votre produit"}</Label>
            <Textarea
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder={aiSourceImage
                ? "Ex: poser le produit sur une table en marbre avec des fleurs, lumière naturelle"
                : "Ex: bouteille de parfum élégante en verre transparent, fond beige minimaliste"}
              rows={4}
              disabled={aiLoading}
            />
            </div>
            <p className="text-xs text-muted-foreground">
              L'image sera ajoutée à la galerie. Pensez à enregistrer le produit ensuite.
            </p>
          </div>
          <DialogFooter className="flex-col-reverse sm:flex-row gap-2">
            <Button variant="outline" onClick={() => setAiOpen(false)} disabled={aiLoading}>
              Annuler
            </Button>
            <Button variant="secondary" onClick={() => handleGenerateAiImage(true)} disabled={aiLoading} className="gap-2">
              <Download className="h-4 w-4" /> Générer & télécharger
            </Button>
            <Button onClick={() => handleGenerateAiImage(false)} disabled={aiLoading}>
              {aiLoading ? (<><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Génération…</>) : "Générer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* GIF generator */}
      <ProductGifGenerator
        open={gifOpen}
        onOpenChange={setGifOpen}
        onGenerated={(file) => {
          setNewImages((prev) => [...prev, addPendingImage(file)]);
          toast({
            title: "✓ GIF ajouté",
            description: "Pensez à enregistrer le produit pour le sauvegarder.",
          });
        }}
        shop={shop}
      />
    </div>
  );
}

/* ─── Toolbar Helpers ────────────────────────────────────── */
function ToolbarButton({ icon, onClick, title, hasDropdown, active }: { icon: React.ReactNode; onClick: () => void; title: string; hasDropdown?: boolean; active?: boolean }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => { e.preventDefault(); onClick(); }}
      title={title}
      className={`h-7 min-w-[28px] px-0.5 flex items-center justify-center rounded transition-colors ${active ? "bg-primary/15 text-primary ring-1 ring-primary/30" : "text-foreground/70 hover:text-foreground hover:bg-muted"}`}
    >
      {icon}
      {hasDropdown && <ChevronDown className="h-2 w-2 ml-0.5 opacity-50" />}
    </button>
  );
}

/**
 * Saisie des options d'une variante. Le texte est gardé tel que tapé et converti en liste à chaque frappe :
 * reconstruire le champ depuis la liste effaçait la virgule et l'espace dès qu'ils étaient tapés, et il était
 * impossible d'écrire plusieurs options. Les virgules entre parenthèses ne séparent pas : « Blanc (S, M), Noir (S) ».
 */
function VariantOptionsInput({ options, onChange }: { options: string[]; onChange: (options: string[]) => void }) {
  const [text, setText] = useState(options.join(", "));
  const lastEmitted = useRef(options);

  // Les boutons « + Tailles S à 3XL » remplacent la liste depuis l'extérieur : on recopie alors dans le champ.
  useEffect(() => {
    if (options.join("\u0001") !== lastEmitted.current.join("\u0001")) {
      lastEmitted.current = options;
      setText(options.join(", "));
    }
  }, [options]);

  return (
    <Input
      value={text}
      placeholder="Ex: S, M, L, XL, 2XL, 3XL OU Blanc (S, M, L, XL), Noir (S, M, L, XL)"
      onChange={(e) => {
        setText(e.target.value);
        const parsed = splitVariantOptions(e.target.value);
        lastEmitted.current = parsed;
        onChange(parsed);
      }}
      onBlur={() => setText(lastEmitted.current.join(", "))}
      className="h-9 font-mono text-xs"
    />
  );
}

function ToolbarDivider() {
  return <div className="w-px h-5 bg-border mx-1" />;
}

function CollapsibleSection({ title, icon, children, defaultOpen = false }: {
  title: string; icon: React.ReactNode; children: React.ReactNode; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="bg-card border shadow-sm rounded-xl overflow-hidden transition-all duration-300">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button type="button" className="w-full flex items-center justify-between py-4 px-5 hover:bg-muted/30 transition-colors">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-primary/10 text-primary rounded-lg">
                {icon}
              </div>
              <span className="font-semibold text-sm sm:text-base">{title}</span>
            </div>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent className="px-5 pb-5 pt-2 border-t bg-muted/5">
          {children}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
