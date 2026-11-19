/**
 * PromptsTab.tsx
 * Store and manage AI prompts with title, prompt text, and one-click copy.
 * Data persisted in Supabase `prompts` table.
 * Columns: id, title, prompt, category, created_at
 */

import { useState, useEffect, useCallback } from "react";
import {
  Plus, Copy, Check, Trash2, Pencil, Loader2,
  Sparkles, Search, X, Save, ChevronDown, ChevronUp,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useToast } from "../../hooks/useToast";

// ── Types ─────────────────────────────────────────────────────────
interface Prompt {
  id:         number;
  title:      string;
  prompt:     string;
  category:   string;
  created_at: string;
}

// ── Style helpers ─────────────────────────────────────────────────
const INPUT = "w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#9B6FD1]/40 focus:border-[#9B6FD1] bg-white placeholder:text-gray-300 transition-colors";
const LABEL = "block text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5";

const CATEGORY_COLORS: Record<string, string> = {
  "Product":    "bg-purple-100 text-purple-700",
  "Marketing":  "bg-pink-100 text-pink-700",
  "SEO":        "bg-blue-100 text-blue-700",
  "Image":      "bg-amber-100 text-amber-700",
  "General":    "bg-gray-100 text-gray-600",
};

const CATEGORIES = ["Product", "Marketing", "Image", "SEO", "General"];

function categoryColor(cat: string) {
  return CATEGORY_COLORS[cat] ?? "bg-gray-100 text-gray-600";
}

// ── Empty form ────────────────────────────────────────────────────
const EMPTY = { title: "", prompt: "", category: "Product" };

// ── Component ─────────────────────────────────────────────────────
export function PromptsTab() {
  const toast = useToast();
  const [prompts, setPrompts]       = useState<Prompt[]>([]);
  const [loading, setLoading]       = useState(false);
  const [saving, setSaving]         = useState(false);
  const [search, setSearch]         = useState("");
  const [filterCat, setFilterCat]   = useState("All");
  const [showForm, setShowForm]     = useState(false);
  const [editId, setEditId]         = useState<number | null>(null);
  const [form, setForm]             = useState({ ...EMPTY });
  const [copiedId, setCopiedId]     = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  // ── Fetch ──────────────────────────────────────────────────────
  const fetchPrompts = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("prompts")
      .select("*")
      .order("created_at", { ascending: false });
    if (!error && data) setPrompts(data as Prompt[]);
    setLoading(false);
  }, []);

  useEffect(() => { fetchPrompts(); }, [fetchPrompts]);

  // ── Save (add or edit) ─────────────────────────────────────────
  const handleSave = async () => {
    if (!form.title.trim()) { toast.show("Title is required.", "error"); return; }
    if (!form.prompt.trim()) { toast.show("Prompt text is required.", "error"); return; }
    setSaving(true);
    if (editId !== null) {
      const { error } = await supabase
        .from("prompts")
        .update({ title: form.title.trim(), prompt: form.prompt.trim(), category: form.category })
        .eq("id", editId);
      if (error) { toast.show("Failed to update prompt.", "error"); }
      else {
        setPrompts((prev) => prev.map((p) =>
          p.id === editId ? { ...p, title: form.title.trim(), prompt: form.prompt.trim(), category: form.category } : p
        ));
        toast.show("Prompt updated!");
      }
    } else {
      const { data, error } = await supabase
        .from("prompts")
        .insert({ title: form.title.trim(), prompt: form.prompt.trim(), category: form.category })
        .select()
        .single();
      if (error) { toast.show("Failed to save prompt.", "error"); }
      else {
        setPrompts((prev) => [data as Prompt, ...prev]);
        toast.show("Prompt saved!");
      }
    }
    setSaving(false);
    setShowForm(false);
    setEditId(null);
    setForm({ ...EMPTY });
  };

  // ── Delete ─────────────────────────────────────────────────────
  const handleDelete = async (id: number) => {
    setDeletingId(id);
    const { error } = await supabase.from("prompts").delete().eq("id", id);
    if (error) toast.show("Failed to delete.", "error");
    else {
      setPrompts((prev) => prev.filter((p) => p.id !== id));
      toast.show("Deleted.");
    }
    setDeletingId(null);
  };

  // ── Copy ───────────────────────────────────────────────────────
  const handleCopy = async (p: Prompt) => {
    try {
      await navigator.clipboard.writeText(p.prompt);
      setCopiedId(p.id);
      toast.show(`"${p.title}" copied!`);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Fallback for browsers that block clipboard API
      const el = document.createElement("textarea");
      el.value = p.prompt;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopiedId(p.id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  // ── Edit ───────────────────────────────────────────────────────
  const startEdit = (p: Prompt) => {
    setEditId(p.id);
    setForm({ title: p.title, prompt: p.prompt, category: p.category });
    setShowForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const cancelForm = () => {
    setShowForm(false);
    setEditId(null);
    setForm({ ...EMPTY });
  };

  // ── Filter ─────────────────────────────────────────────────────
  const filtered = prompts.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchSearch = !q || p.title.toLowerCase().includes(q) || p.prompt.toLowerCase().includes(q);
    const matchCat    = filterCat === "All" || p.category === filterCat;
    return matchSearch && matchCat;
  });

  // ── Render ─────────────────────────────────────────────────────
  return (
    <div className="space-y-5">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#9B6FD1]/10 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-[#9B6FD1]" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-gray-900">AI Prompts</h2>
            <p className="text-xs text-gray-400">{prompts.length} saved prompt{prompts.length !== 1 ? "s" : ""} · click copy to use</p>
          </div>
        </div>
        <button
          onClick={() => { setShowForm((v) => !v); if (showForm) cancelForm(); }}
          className="flex items-center gap-2 px-4 py-2 bg-[#9B6FD1] hover:bg-[#8558c5] text-white text-sm font-semibold rounded-xl transition-colors"
        >
          {showForm ? <><X className="w-4 h-4" /> Cancel</> : <><Plus className="w-4 h-4" /> New Prompt</>}
        </button>
      </div>

      {/* Add / Edit form */}
      {showForm && (
        <div className="bg-white rounded-2xl border border-[#9B6FD1]/20 shadow-sm overflow-hidden">
          <div className="bg-[#F3EEFB]/60 px-5 py-3 border-b border-[#9B6FD1]/10 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#9B6FD1]" />
            <span className="text-sm font-semibold text-[#9B6FD1]">
              {editId !== null ? "Edit Prompt" : "New Prompt"}
            </span>
          </div>
          <div className="p-5 space-y-4">
            {/* Title + Category */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className={LABEL}>Title</label>
                <input
                  type="text"
                  className={INPUT}
                  placeholder='e.g. "Product description for earrings"'
                  value={form.title}
                  onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
                />
              </div>
              <div>
                <label className={LABEL}>Category</label>
                <select
                  className={INPUT}
                  value={form.category}
                  onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                >
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>
            {/* Prompt text */}
            <div>
              <label className={LABEL}>Prompt Text</label>
              <textarea
                rows={6}
                className={`${INPUT} resize-y font-mono text-xs leading-relaxed`}
                placeholder="Write your full prompt here…"
                value={form.prompt}
                onChange={(e) => setForm((p) => ({ ...p, prompt: e.target.value }))}
              />
              <p className="text-[10px] text-gray-400 mt-1 text-right">{form.prompt.length} characters</p>
            </div>
            {/* Actions */}
            <div className="flex items-center gap-3">
              <button
                onClick={handleSave}
                disabled={saving}
                className="flex items-center gap-2 px-5 py-2.5 bg-[#9B6FD1] hover:bg-[#8558c5] text-white text-sm font-semibold rounded-xl transition-colors disabled:opacity-60"
              >
                {saving ? <><Loader2 className="w-4 h-4 animate-spin" /> Saving…</> : <><Save className="w-4 h-4" /> Save Prompt</>}
              </button>
              <button onClick={cancelForm} className="text-sm text-gray-400 hover:text-gray-600 transition-colors">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Search + category filter */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm px-4 py-3 flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-gray-400 shrink-0" />
          <input
            type="text"
            className="flex-1 border-none outline-none text-sm text-gray-700 placeholder:text-gray-300 bg-transparent"
            placeholder="Search prompts…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button onClick={() => setSearch("")} className="text-gray-300 hover:text-gray-500">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {["All", ...CATEGORIES].map((c) => (
            <button
              key={c}
              onClick={() => setFilterCat(c)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all ${
                filterCat === c
                  ? "bg-[#9B6FD1] border-[#9B6FD1] text-white"
                  : "bg-white border-gray-200 text-gray-500 hover:border-[#9B6FD1]/40"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <span className="text-xs text-gray-400 shrink-0">{filtered.length} prompt{filtered.length !== 1 ? "s" : ""}</span>
      </div>

      {/* Prompt cards */}
      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-gray-400">
          <Loader2 className="w-5 h-5 animate-spin" />
          <span className="text-sm">Loading prompts…</span>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 gap-3 text-gray-400">
          <Sparkles className="w-10 h-10 text-gray-200" />
          <p className="text-sm font-medium text-gray-500">
            {prompts.length === 0 ? "No prompts yet" : "No prompts match your search"}
          </p>
          {prompts.length === 0 && (
            <button
              onClick={() => setShowForm(true)}
              className="text-xs text-[#9B6FD1] hover:underline font-semibold"
            >
              Add your first prompt →
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((p) => {
            const isExpanded = expandedId === p.id;
            const isCopied   = copiedId === p.id;
            const preview    = p.prompt.length > 120 ? p.prompt.slice(0, 120) + "…" : p.prompt;

            return (
              <div
                key={p.id}
                className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden hover:border-[#9B6FD1]/20 transition-colors"
              >
                {/* Card header */}
                <div className="flex items-center gap-3 px-4 py-3">
                  {/* Category badge */}
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${categoryColor(p.category)}`}>
                    {p.category}
                  </span>

                  {/* Title */}
                  <p className="text-sm font-semibold text-gray-800 flex-1 min-w-0 truncate">
                    {p.title}
                  </p>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Copy button — primary action */}
                    <button
                      onClick={() => handleCopy(p)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                        isCopied
                          ? "bg-green-500 text-white"
                          : "bg-[#9B6FD1] hover:bg-[#8558c5] text-white"
                      }`}
                    >
                      {isCopied
                        ? <><Check className="w-3.5 h-3.5" /> Copied!</>
                        : <><Copy className="w-3.5 h-3.5" /> Copy</>}
                    </button>

                    {/* Edit */}
                    <button
                      onClick={() => startEdit(p)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-[#9B6FD1] hover:bg-[#F3EEFB] transition-colors border border-gray-200"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    {/* Delete */}
                    <button
                      onClick={() => handleDelete(p.id)}
                      disabled={deletingId === p.id}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors border border-gray-200 disabled:opacity-60"
                    >
                      {deletingId === p.id
                        ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        : <Trash2 className="w-3.5 h-3.5" />}
                    </button>

                    {/* Expand toggle */}
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : p.id)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-50 transition-colors border border-gray-200"
                    >
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Prompt preview / full text */}
                <div
                  className="px-4 pb-3 cursor-pointer"
                  onClick={() => setExpandedId(isExpanded ? null : p.id)}
                >
                  {isExpanded ? (
                    <pre className="text-xs text-gray-600 font-mono whitespace-pre-wrap leading-relaxed bg-gray-50 rounded-xl p-3 border border-gray-100 max-h-64 overflow-y-auto">
                      {p.prompt}
                    </pre>
                  ) : (
                    <p className="text-xs text-gray-500 leading-relaxed line-clamp-2">{preview}</p>
                  )}
                  <p className="text-[10px] text-gray-300 mt-1.5">
                    {new Date(p.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                    {" · "}{p.prompt.length} chars
                    {!isExpanded && p.prompt.length > 120 && (
                      <span className="text-[#9B6FD1] ml-1">· tap to expand</span>
                    )}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
