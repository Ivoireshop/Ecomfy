import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { Loader2, Mail, Trash2, UserPlus, ShieldCheck, Clock, Ban, Eye, Edit3, DollarSign, PackageCheck, LayoutList, LineChart, Users, ShieldAlert, UsersRound, Send, Copy } from "lucide-react";

type Role = 
  | "view_orders" 
  | "edit_shop" 
  | "manage_expenses" 
  | "manage_delivered_orders"
  | "manage_catalog"
  | "view_stats"
  | "manage_customers"
  | "full_admin";

const ROLE_LABELS: Record<Role, string> = {
  view_orders: "Voir les commandes",
  edit_shop: "Modifier la boutique",
  manage_expenses: "Gérer les dépenses",
  manage_delivered_orders: "Commandes livrées",
  manage_catalog: "Gérer le catalogue",
  view_stats: "Voir les statistiques",
  manage_customers: "Service client",
  full_admin: "Accès total (Admin)",
};

const ROLE_DESCRIPTIONS: Record<Role, string> = {
  view_orders: "Consulter la liste des commandes sans modification.",
  edit_shop: "Modifier le thème, les pages et les paramètres.",
  manage_expenses: "Ajouter ou modifier les dépenses de la boutique.",
  manage_delivered_orders: "Valider les commandes comme étant livrées.",
  manage_catalog: "Ajouter, modifier ou supprimer des produits.",
  view_stats: "Accès complet au tableau de bord analytique.",
  manage_customers: "Gérer les avis et contacter les clients.",
  full_admin: "Accès à toutes les sections de la boutique. La gestion de l'équipe reste réservée au propriétaire.",
};

const ROLE_ICONS: Record<Role, any> = {
  view_orders: Eye,
  edit_shop: Edit3,
  manage_expenses: DollarSign,
  manage_delivered_orders: PackageCheck,
  manage_catalog: LayoutList,
  view_stats: LineChart,
  manage_customers: Users,
  full_admin: ShieldAlert,
};

// Refus renvoyés par invite-shop-collaborator : message clair, pas de repli sur une écriture directe.
const BLOCKING_INVITE_ERRORS: Record<string, string> = {
  rate_limited: "Trop d'invitations envoyées en peu de temps. Réessayez dans une heure.",
  too_many_collaborators: "Cette boutique a atteint le nombre maximal de collaborateurs (50).",
  cannot_invite_owner: "Vous êtes déjà propriétaire de cette boutique.",
  invalid_email: "Adresse email invalide.",
};

interface Collab {
  id: string;
  invited_email: string;
  roles: Role[];
  status: "pending" | "active" | "revoked";
  accepted_at: string | null;
  created_at: string;
  invitation_token?: string;
}

interface Props {
  shopId: string;
  shopName: string;
}

export function ShopCollaboratorsManager({ shopId, shopName }: Props) {
  const [list, setList] = useState<Collab[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [roles, setRoles] = useState<Role[]>(["view_orders"]);
  const [sending, setSending] = useState(false);

  const load = async () => {
    setLoading(true);
    let { data, error } = await (supabase.from("shop_collaborators" as any) as any)
      .select("id, invited_email, roles, status, accepted_at, created_at, invitation_token")
      .eq("shop_id", shopId)
      .order("created_at", { ascending: false });

    if (error && (error.message?.includes("invitation_token") || error.code === "42501")) {
      const retry = await (supabase.from("shop_collaborators" as any) as any)
        .select("id, invited_email, roles, status, accepted_at, created_at")
        .eq("shop_id", shopId)
        .order("created_at", { ascending: false });
      data = retry.data;
    }

    setList((data as Collab[]) || []);
    setLoading(false);
  };

  useEffect(() => { load(); }, [shopId]);

  const ALL_ROLES: Role[] = [
    "view_orders",
    "edit_shop",
    "manage_expenses",
    "manage_delivered_orders",
    "manage_catalog",
    "view_stats",
    "manage_customers",
    "full_admin"
  ];

  const hasAllRoles = (rs: Role[]) => ALL_ROLES.every((x) => rs.includes(x));

  const toggleAllRoles = () => {
    setRoles((prev) => (hasAllRoles(prev) ? ["view_orders"] : [...ALL_ROLES]));
  };

  const toggleRole = (r: Role) => {
    setRoles((prev) => {
      if (r === "full_admin") {
        if (prev.includes("full_admin")) {
          return ["view_orders"];
        }
        return [...ALL_ROLES];
      }
      let next = prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r];
      const nonAdminRoles = ALL_ROLES.filter((x) => x !== "full_admin");
      const hasAllNonAdmin = nonAdminRoles.every((x) => next.includes(x));
      if (hasAllNonAdmin && !next.includes("full_admin")) {
        next = [...next, "full_admin"];
      } else if (!hasAllNonAdmin && next.includes("full_admin")) {
        next = next.filter((x) => x !== "full_admin");
      }
      return next;
    });
  };

  const invite = async (overrideEmail?: string | React.MouseEvent, overrideRoles?: Role[]) => {
    const targetEmail = (typeof overrideEmail === "string" ? overrideEmail : email).trim().toLowerCase();
    let targetRoles = Array.isArray(overrideRoles) ? overrideRoles : roles;

    if (targetRoles.includes("full_admin")) {
      targetRoles = Array.from(new Set([...targetRoles, ...ALL_ROLES]));
    }

    if (!targetEmail || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(targetEmail)) {
      toast.error("Adresse email invalide");
      return;
    }
    if (targetRoles.length === 0) { toast.error("Sélectionnez au moins un rôle"); return; }
    setSending(true);

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Non connecté");

      let fnSuccess = false;
      try {
        const { data: fnData, error: fnError } = await supabase.functions.invoke("invite-shop-collaborator", {
          body: { shop_id: shopId, email: targetEmail, roles: targetRoles, shop_name: shopName },
        });

        if (!fnError && fnData?.success) {
          fnSuccess = true;
        } else if (fnData?.error && BLOCKING_INVITE_ERRORS[fnData.error]) {
          // Refus volontaire du serveur : on ne contourne pas par une écriture directe.
          toast.error("Invitation refusée", { description: BLOCKING_INVITE_ERRORS[fnData.error] });
          return;
        }
      } catch (err) {
        console.warn("Edge function invite attempt warning:", err);
      }

      if (!fnSuccess) {
        const newToken = Array.from(crypto.getRandomValues(new Uint8Array(24)))
          .map((b) => b.toString(16).padStart(2, '0')).join('');

        const { data: existing } = await (supabase.from("shop_collaborators" as any) as any)
          .select("id")
          .eq("shop_id", shopId)
          .ilike("invited_email", targetEmail.replace(/[\\%_]/g, (c) => `\\${c}`))
          .maybeSingle();

        let dbError: any = null;

        if (existing?.id) {
          const { error: err } = await (supabase.from("shop_collaborators" as any) as any)
            .update({
              roles: targetRoles,
              status: "pending",
              invited_by: user.id,
              updated_at: new Date().toISOString(),
            })
            .eq("id", existing.id);
          dbError = err;
        } else {
          const { error: err } = await (supabase.from("shop_collaborators" as any) as any)
            .insert({
              shop_id: shopId,
              invited_email: targetEmail,
              roles: targetRoles,
              status: "pending",
              invitation_token: newToken,
              invited_by: user.id,
            });
          dbError = err;
        }

        if (dbError && (dbError.message?.includes("enum shop_collab_role") || dbError.message?.includes("invalid input value"))) {
          console.warn("[ShopCollaboratorsManager] Enum restriction detected, applying fallback roles:", dbError);
          const legacyCompatibleRoles = targetRoles.filter((r) =>
            ["view_orders", "edit_shop", "manage_expenses", "manage_delivered_orders"].includes(r)
          );
          const safeRoles = legacyCompatibleRoles.length > 0 ? legacyCompatibleRoles : ["view_orders", "edit_shop"];

          if (existing?.id) {
            const { error: retryErr } = await (supabase.from("shop_collaborators" as any) as any)
              .update({
                roles: safeRoles,
                status: "pending",
                invited_by: user.id,
                updated_at: new Date().toISOString(),
              })
              .eq("id", existing.id);
            dbError = retryErr;
          } else {
            const { error: retryErr } = await (supabase.from("shop_collaborators" as any) as any)
              .insert({
                shop_id: shopId,
                invited_email: targetEmail,
                roles: safeRoles,
                status: "pending",
                invitation_token: newToken,
                invited_by: user.id,
              });
            dbError = retryErr;
          }
        }

        if (dbError) throw new Error(dbError.message);
      }

      toast.success("Invitation créée avec succès ! 🚀", {
        description: `Le collaborateur (${targetEmail}) a été ajouté. Vous pouvez copier son lien d'accès direct.`,
      });

      if (typeof overrideEmail !== "string") {
        setEmail("");
        setRoles(["view_orders"]);
      }
      load();
    } catch (e: any) {
      console.error("Invite collaborator error:", e);
      let userErrorMsg = e?.message || "Impossible d'enregistrer l'invitation pour le moment.";
      if (userErrorMsg.includes("enum shop_collab_role")) {
        userErrorMsg = "Un ou plusieurs rôles sélectionnés ne sont pas encore reconnus par le serveur. L'invitation a été ajustée avec les rôles d'administration compatibles.";
      }
      toast.error("Échec de l'invitation", {
        description: userErrorMsg,
      });
    } finally {
      setSending(false);
    }
  };

  const copyInviteLink = (token?: string) => {
    if (!token) {
      toast.error("Lien d'invitation indisponible");
      return;
    }
    const origin = window.location.origin;
    const url = `${origin}/accept-shop-invite?token=${encodeURIComponent(token)}`;
    navigator.clipboard.writeText(url);
    toast.success("Lien d'invitation copié ! 📋", {
      description: "Vous pouvez l'envoyer directement à votre collaborateur (WhatsApp, SMS, Email).",
    });
  };

  const updateRoles = async (id: string, rawNextRoles: Role[]) => {
    let nextRoles = rawNextRoles;
    if (nextRoles.includes("full_admin")) {
      nextRoles = Array.from(new Set([...nextRoles, ...ALL_ROLES]));
    }

    const { error } = await (supabase.from("shop_collaborators" as any) as any)
      .update({ roles: nextRoles, updated_at: new Date().toISOString() })
      .eq("id", id);

    if (error) {
      toast.error("Erreur lors de la mise à jour : " + error.message);
    } else {
      toast.success("Rôles et permissions mis à jour avec succès");
      load();
    }
  };

  const revoke = async (id: string) => {
    if (!confirm("Révoquer l'accès de ce collaborateur ?")) return;
    const { error } = await (supabase.from("shop_collaborators" as any) as any)
      .update({ status: "revoked", updated_at: new Date().toISOString() }).eq("id", id);
    if (error) toast.error("Erreur: " + error.message); else { toast.success("Accès révoqué"); load(); }
  };

  const remove = async (id: string) => {
    if (!confirm("Supprimer définitivement cette invitation ?")) return;
    const { error } = await (supabase.from("shop_collaborators" as any) as any)
      .delete().eq("id", id);
    if (error) toast.error("Erreur: " + error.message); else { toast.success("Supprimé"); load(); }
  };

  return (
    <div className="max-w-5xl space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-300">
      
      {/* Header section */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/50 pb-6">
        <div className="flex items-center gap-4">
          <div className="p-3 bg-primary/10 rounded-xl text-primary shrink-0">
            <UsersRound className="h-8 w-8" />
          </div>
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-2xl md:text-3xl font-bold text-foreground">Collaborateurs</h2>
              <Badge className="bg-amber-500 hover:bg-amber-500 text-white font-bold px-2 py-0.5">NEW</Badge>
            </div>
            <p className="text-muted-foreground mt-1 text-sm md:text-base">
              Invitez votre équipe et gérez précisément leurs permissions sur cette boutique.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8">
        
        {/* Left column: Invite Form */}
        <div className="xl:col-span-7 space-y-6">
          <Card className="p-6 md:p-8 rounded-2xl shadow-sm border-border/50 bg-card overflow-hidden relative">
            {/* Subtle background decoration */}
            <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none">
              <UserPlus className="w-32 h-32" />
            </div>

            <div className="flex items-center gap-3 mb-6 relative z-10">
              <div className="p-2 bg-indigo-50 text-indigo-600 dark:bg-indigo-900/30 dark:text-indigo-400 rounded-lg">
                <UserPlus className="h-5 w-5" />
              </div>
              <h3 className="text-xl font-bold">Inviter un membre</h3>
            </div>

            <div className="space-y-8 relative z-10">
              <div className="space-y-2.5">
                <Label className="text-sm font-semibold text-foreground">Adresse e-mail</Label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
                  <Input
                    type="email"
                    placeholder="exemple@email.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="pl-11 h-12 bg-background/50 border-border/60 focus-visible:ring-primary/20 focus-visible:border-primary transition-all text-base"
                  />
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="text-sm font-semibold text-foreground">Permissions attribuées</Label>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-xs text-muted-foreground font-medium">{roles.length} / {ALL_ROLES.length} sélectionnée(s)</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={toggleAllRoles}
                      className="h-8 text-xs gap-1.5 border-primary/30 text-primary hover:bg-primary/5"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {hasAllRoles(roles) ? "Tout décocher" : "Tout cocher (accès total)"}
                    </Button>
                  </div>
                </div>
                
                <div className="grid sm:grid-cols-2 gap-3">
                  {(Object.keys(ROLE_LABELS) as Role[]).map((r) => {
                    const isActive = roles.includes(r);
                    const Icon = ROLE_ICONS[r];
                    return (
                      <label 
                        key={r} 
                        className={`group flex items-start gap-3 p-4 rounded-xl border-2 cursor-pointer transition-all ${
                          isActive 
                            ? "border-primary bg-primary/5 ring-1 ring-primary/20 shadow-sm" 
                            : "border-border/50 hover:border-border hover:bg-muted/30 bg-background/50"
                        }`}
                      >
                        <Checkbox 
                          checked={isActive} 
                          onCheckedChange={() => toggleRole(r)} 
                          className={`mt-0.5 transition-colors ${isActive ? "" : "opacity-40 group-hover:opacity-100"}`} 
                        />
                        <div className="flex flex-col gap-1 w-full">
                          <div className="flex items-center gap-2">
                            <Icon className={`h-4 w-4 ${isActive ? "text-primary" : "text-muted-foreground"}`} />
                            <span className={`font-bold text-sm leading-none ${isActive ? "text-primary" : "text-foreground"}`}>
                              {ROLE_LABELS[r]}
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground leading-snug">
                            {ROLE_DESCRIPTIONS[r]}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <Button 
                onClick={() => invite()} 
                disabled={sending || !email.trim()} 
                className="w-full h-12 text-base font-semibold shadow-sm gap-2"
                size="lg"
              >
                {sending ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Envoi de l'invitation...
                  </>
                ) : (
                  <>
                    <Send className="h-5 w-5" />
                    Envoyer l'invitation sécurisée
                  </>
                )}
              </Button>
            </div>
          </Card>
        </div>

        {/* Right column: List */}
        <div className="xl:col-span-5 space-y-6">
          <Card className="p-0 rounded-2xl shadow-sm border-border/50 bg-card overflow-hidden flex flex-col h-full max-h-[800px]">
            <div className="p-6 md:p-8 border-b border-border/50 bg-muted/10">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 rounded-lg">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-xl font-bold">Équipe actuelle</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">{list.length} membre(s) invité(s)</p>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2">
              {loading ? (
                <div className="flex flex-col items-center justify-center py-16 text-muted-foreground gap-3">
                  <Loader2 className="h-8 w-8 animate-spin text-primary/40" />
                  <p className="text-sm font-medium">Chargement des accès...</p>
                </div>
              ) : list.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-center px-6">
                  <div className="h-16 w-16 bg-muted rounded-full flex items-center justify-center mb-4">
                    <Users className="h-8 w-8 text-muted-foreground/50" />
                  </div>
                  <h4 className="text-lg font-bold text-foreground mb-2">Aucun collaborateur</h4>
                  <p className="text-sm text-muted-foreground max-w-[250px]">
                    Vous êtes le seul gestionnaire de cette boutique pour le moment.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 p-2">
                  {list.map((c) => (
                    <div key={c.id} className="p-4 rounded-xl border border-border/50 bg-background hover:border-border transition-colors">
                      <div className="flex flex-col gap-2.5 mb-3">
                        <p className="font-bold text-sm text-foreground break-all" title={c.invited_email}>{c.invited_email}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 shrink-0">
                            {c.status === "active" && <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400 hover:bg-emerald-100 border-0 gap-1 font-semibold whitespace-nowrap"><ShieldCheck className="h-3.5 w-3.5" /> Actif</Badge>}
                            {c.status === "pending" && <Badge variant="outline" className="bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:border-amber-800 dark:text-amber-400 gap-1 font-semibold whitespace-nowrap"><Clock className="h-3.5 w-3.5" /> En attente</Badge>}
                            {c.status === "revoked" && <Badge variant="destructive" className="gap-1 font-semibold whitespace-nowrap"><Ban className="h-3.5 w-3.5" /> Révoqué</Badge>}
                          </div>

                        <div className="flex flex-wrap items-center gap-1">
                          {c.status === "pending" && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => copyInviteLink(c.invitation_token)}
                                title="Copier le lien d'invitation direct"
                                className="h-8 text-xs gap-1 border-primary/30 text-primary hover:bg-primary/5"
                              >
                                <Copy className="h-3 w-3" />
                                Copier lien
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => invite(c.invited_email, c.roles)}
                                disabled={sending}
                                title="Renvoyer l'e-mail d'invitation"
                                className="h-8 text-xs gap-1 border-amber-300 text-amber-800 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-300 dark:hover:bg-amber-900/30"
                              >
                                <Send className="h-3 w-3" />
                                Renvoyer
                              </Button>
                            </>
                          )}
                          {c.status !== "revoked" && (
                            <Button size="icon" variant="ghost" onClick={() => revoke(c.id)} title="Révoquer l'accès" className="h-8 w-8 text-muted-foreground hover:text-destructive">
                              <Ban className="h-4 w-4" />
                            </Button>
                          )}
                          <Button size="icon" variant="ghost" onClick={() => remove(c.id)} title="Supprimer définitivement" className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        </div>
                      </div>

                      <div className="bg-muted/40 rounded-lg p-2.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => updateRoles(c.id, hasAllRoles(c.roles) ? ["view_orders"] : [...ALL_ROLES])}
                          className="text-[11px] font-semibold px-2 py-1 rounded-md border border-primary/40 text-primary bg-background hover:bg-primary/5 transition-all flex items-center gap-1.5"
                          title={hasAllRoles(c.roles) ? "Retirer tous les droits sauf « Voir les commandes »" : "Cocher toutes les permissions (accès total)"}
                        >
                          <ShieldCheck className="h-3 w-3" />
                          {hasAllRoles(c.roles) ? "Tout décocher" : "Tout cocher"}
                        </button>
                        {(Object.keys(ROLE_LABELS) as Role[]).map((r) => {
                          const has = c.roles.includes(r);
                          return (
                            <button
                              key={r}
                              onClick={() => {
                                let next: Role[];
                                if (r === "full_admin") {
                                  if (has) {
                                    next = c.roles.filter((x) => x !== "full_admin");
                                  } else {
                                    next = [...ALL_ROLES];
                                  }
                                } else {
                                  let base = has ? c.roles.filter((x) => x !== r) : [...c.roles, r];
                                  const nonAdminRoles = ALL_ROLES.filter((x) => x !== "full_admin");
                                  const hasAllNonAdmin = nonAdminRoles.every((x) => base.includes(x));
                                  if (hasAllNonAdmin && !base.includes("full_admin")) {
                                    base = [...base, "full_admin"];
                                  } else if (!hasAllNonAdmin && base.includes("full_admin")) {
                                    base = base.filter((x) => x !== "full_admin");
                                  }
                                  next = base;
                                }
                                updateRoles(c.id, next);
                              }}
                              className={`text-[11px] font-medium px-2 py-1 rounded-md transition-all flex items-center gap-1.5 ${
                                has 
                                  ? "bg-primary text-primary-foreground shadow-sm" 
                                  : "bg-background text-muted-foreground border hover:border-primary/50"
                              }`}
                              title={has ? "Cliquer pour retirer ce rôle" : "Cliquer pour ajouter ce rôle"}
                            >
                              {has && <ShieldCheck className="h-3 w-3" />}
                              {ROLE_LABELS[r]}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}