import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import {
  Package, ShoppingBag, Tag, ImageIcon, BarChart3, Printer, Settings, Sparkles, LogOut, Gift, Package2, Receipt, IndianRupee, Lock,
} from "lucide-react";
import { getSetting, setSetting } from "../lib/settings";import { ProductsTab }   from "../components/admin/ProductsTab";
import { OrdersTab }     from "../components/admin/OrdersTab";
import { CategoriesTab } from "../components/admin/CategoriesTab";
import { SettingsTab }   from "../components/admin/SettingsTab";
import { PostEditor }         from "../components/admin/PostEditor";
import { ReportTab }          from "../components/admin/ReportTab";
import { ShiprocketPDFPrinter } from "../components/admin/ShiprocketPDFPrinter";
import { FestivalsTab } from "../components/admin/FestivalsTab";
import { ReferralsTab } from "../components/admin/ReferralsTab";
import { ComboBoxesTab } from "../components/admin/ComboBoxesTab";
import { BillingTab }   from "../components/admin/BillingTab";
import { PriceSetupTab } from "../components/admin/PriceSetupTab";
import { PromptsTab }    from "../components/admin/PromptsTab";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, X } from "lucide-react";
import { useToast } from "../hooks/useToast";

type Tab = "products" | "orders" | "categories" | "post" | "report" | "label" | "settings" | "festivals" | "referrals" | "combos" | "billing" | "prices" | "prompts" | "catalog";

const TABS: { id: Tab; icon: React.ElementType; label: string }[] = [
  { id: "products",   icon: Package,       label: "Products"    },
  { id: "catalog",    icon: ImageIcon,     label: "Catalog"     },
  { id: "orders",     icon: ShoppingBag,   label: "Orders"      },
  { id: "billing",    icon: Receipt,       label: "Billing"     },
  { id: "prices",     icon: IndianRupee,   label: "Prices"      },
  { id: "prompts",    icon: Sparkles,      label: "Prompts"     },
  { id: "categories", icon: Tag,           label: "Categories"  },
  { id: "post",       icon: ImageIcon,     label: "Post"        },
  { id: "report",     icon: BarChart3,     label: "Report"      },
  { id: "label",      icon: Printer,       label: "Label Print" },
  { id: "festivals",  icon: Sparkles,      label: "Festivals"   },
  { id: "combos",     icon: Package2,      label: "Combo Boxes" },
  { id: "referrals",  icon: Gift,          label: "Referrals"   },
  { id: "settings",   icon: Settings,      label: "Settings"    },
];

export function AdminPanel() {
  const [, navigate] = useLocation();
  const [activeTab, setActiveTab] = useState<Tab>("products");
  const toast = useToast();

  // ── Tab access control ─────────────────────────────────────────
  const [disabledTabs, setDisabledTabs] = useState<string[]>([]);
  const [lockHash,     setLockHash]     = useState<string>("");
  const [lockModalTab, setLockModalTab] = useState<string | null>(null);
  const [lockPw,       setLockPw]       = useState("");
  const [lockError,    setLockError]    = useState("");
  const [lockUnlocking, setLockUnlocking] = useState(false);

  useEffect(() => {
    Promise.all([
      getSetting("disabled_tabs"),
      getSetting("tabs_lock_password"),
    ]).then(([tabs, hash]) => {
      if (tabs) { try { setDisabledTabs(JSON.parse(tabs) as string[]); } catch { /* */ } }
      if (hash) setLockHash(hash);
    });
  }, []);

  // Hash helper — with fallback for HTTP (crypto.subtle needs HTTPS)
  const sha256 = async (text: string): Promise<string> => {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const data = new TextEncoder().encode(text);
      const hash = await crypto.subtle.digest("SHA-256", data);
      return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    // HTTP fallback
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    const base = h.toString(16).padStart(8, "0");
    return (base + base + base + base + base + base + base + base).slice(0, 64);
  };

  const handleTabClick = (id: Tab) => {
    if (disabledTabs.includes(id)) {
      setLockModalTab(id);
      setLockPw("");
      setLockError("");
    } else {
      setActiveTab(id);
    }
  };

  const handleUnlock = async () => {
    if (!lockPw) return;
    setLockUnlocking(true);
    const entered = await sha256(lockPw);
    if (entered === lockHash) {
      // Re-enable this tab permanently
      const newDisabled = disabledTabs.filter((t) => t !== lockModalTab);
      setDisabledTabs(newDisabled);
      await setSetting("disabled_tabs", JSON.stringify(newDisabled));
      setActiveTab(lockModalTab as Tab);
      setLockModalTab(null);
      setLockPw("");
      setLockError("");
    } else {
      setLockError("Incorrect password.");
    }
    setLockUnlocking(false);
  };

  // Auth guard
  useEffect(() => {
    if (!sessionStorage.getItem("sns_admin")) navigate("/admin");
  }, [navigate]);

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Top bar */}
      <header className="bg-white border-b border-gray-100 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-[#9B6FD1] flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <span className="font-serif text-gray-900 font-semibold">Admin Panel</span>
          </div>
          <div className="flex items-center gap-3">
            <a href="/" className="text-sm text-gray-500 hover:text-[#9B6FD1] transition-colors">
              View Store
            </a>
            <button
              onClick={() => { sessionStorage.removeItem("sns_admin"); navigate("/admin"); }}
              className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-red-500 transition-colors"
            >
              <LogOut className="w-4 h-4" /> Logout
            </button>
          </div>
        </div>

        {/* Tab bar */}
        <div className="max-w-5xl mx-auto border-t border-gray-100">
          <div className="overflow-x-auto scrollbar-none">
            <div className="flex px-2 min-w-max lg:min-w-0 lg:flex-wrap">
              {TABS.map(({ id, icon: Icon, label }) => {
                const isDisabled = disabledTabs.includes(id);
                return (
                  <button
                    key={id}
                    onClick={() => handleTabClick(id)}
                    className={`flex items-center gap-1 px-2 py-2.5 text-xs font-medium border-b-2 whitespace-nowrap transition-colors sm:gap-1.5 sm:px-3 sm:text-sm ${
                      isDisabled
                        ? "border-transparent text-gray-300 cursor-not-allowed"
                        : activeTab === id
                        ? "border-[#9B6FD1] text-[#9B6FD1]"
                        : "border-transparent text-gray-500 hover:text-gray-700"
                    }`}
                    title={isDisabled ? "Tab locked — click to unlock" : label}
                  >
                    {isDisabled
                      ? <Lock className="w-3.5 h-3.5 flex-shrink-0 sm:w-4 sm:h-4 text-gray-300" />
                      : <Icon className="w-3.5 h-3.5 flex-shrink-0 sm:w-4 sm:h-4" />}
                    {label}
                    {isDisabled && <Lock className="w-2.5 h-2.5 text-gray-300 ml-0.5" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </header>

      {/* Tab content */}
      <div className="max-w-5xl mx-auto px-3 sm:px-4 py-6 sm:py-8 space-y-8">
        {activeTab === "products"   && <ProductsTab />}
        {activeTab === "catalog"    && <ProductsTab viewOnly />}
        {activeTab === "orders"     && <OrdersTab />}
        {activeTab === "billing"    && <BillingTab />}
        {activeTab === "prices"     && <PriceSetupTab />}
        {activeTab === "prompts"    && <PromptsTab />}
        {activeTab === "categories" && <CategoriesTab />}
        {activeTab === "post"       && <PostEditor />}
        {activeTab === "report"     && <ReportTab />}
        {activeTab === "label"      && <ShiprocketPDFPrinter />}
        {activeTab === "festivals"  && <FestivalsTab />}
        {activeTab === "combos"     && <ComboBoxesTab />}
        {activeTab === "referrals"  && <ReferralsTab />}
        {activeTab === "settings"   && <SettingsTab />}
      </div>

      {/* Lock modal */}
      <AnimatePresence>
        {lockModalTab && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
            onClick={() => { setLockModalTab(null); setLockPw(""); setLockError(""); }}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl shadow-xl w-full max-w-xs p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#F3EEFB] flex items-center justify-center">
                  <Lock className="w-5 h-5 text-[#9B6FD1]" />
                </div>
                <div>
                  <p className="font-semibold text-gray-800 text-sm">Tab Locked</p>
                  <p className="text-xs text-gray-400">
                    "{TABS.find((t) => t.id === lockModalTab)?.label}" requires a password.
                  </p>
                </div>
              </div>
              <div className="relative">
                <input
                  type="password"
                  value={lockPw}
                  onChange={(e) => { setLockPw(e.target.value); setLockError(""); }}
                  onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
                  autoFocus
                  className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/40 focus:border-[#9B6FD1] pr-10"
                  placeholder="Enter password to unlock"
                />
              </div>
              {lockError && <p className="text-xs text-red-500 font-medium">{lockError}</p>}
              <div className="flex gap-2">
                <button
                  onClick={() => { setLockModalTab(null); setLockPw(""); setLockError(""); }}
                  className="flex-1 py-2 rounded-xl border border-gray-200 text-sm text-gray-500 hover:bg-gray-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleUnlock}
                  disabled={!lockPw || lockUnlocking}
                  className="flex-1 py-2 rounded-xl bg-[#9B6FD1] hover:bg-[#8558c5] text-white text-sm font-semibold transition-colors disabled:opacity-60"
                >
                  {lockUnlocking ? "Checking…" : "Unlock"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Global toast */}
      <AnimatePresence>
        {toast.message && (          <motion.div
            initial={{ opacity: 0, y: 60 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 60 }}
            className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-5 py-3 rounded-2xl shadow-xl text-sm font-medium text-white ${
              toast.type === "error" ? "bg-red-500" : "bg-green-600"
            }`}
          >
            {toast.type === "error" ? <X className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>

      <style>{`
        .label { display: block; font-size: 0.75rem; font-weight: 500; color: #6b7280; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 0.375rem; }
        .input  { width: 100%; padding: 0.625rem 0.875rem; border-radius: 0.75rem; border: 1px solid #e5e7eb; font-size: 0.875rem; color: #1f2937; outline: none; transition: border-color 0.15s, box-shadow 0.15s; background: white; }
        .input:focus { border-color: #9B6FD1; box-shadow: 0 0 0 3px rgba(155,111,209,0.15); }
      `}</style>
    </div>
  );
}
