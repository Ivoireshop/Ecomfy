import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Eye, EyeOff, Loader2, Search, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ListPagination } from "@/components/ListPagination";
import { usePagedList } from "@/hooks/usePagedList";
import { supabase } from "@/integrations/supabase/client";
import { readPage, searchFilter } from "@/lib/pagination";

const errorMessage = (error: unknown, fallback: string) => (error as { message?: string } | null)?.message || fallback;

const STUDENTS_PAGE_SIZE = 10;
const OFFERED = "Offert";
const PAYMENT_METHODS = ["Wave", "Orange Money", "MTN Mobile Money", "Moov Money", "Espèces", "Virement bancaire", OFFERED];

// RPC de la migration 20261210120000, absente des types générés.
const db = supabase as unknown as SupabaseClient;

type StudentEnrollment = {
  id: string;
  student_name: string;
  student_email: string;
  payment_status: string;
  payment_method: string | null;
  amount_paid: number | null;
  transaction_reference: string | null;
  created_at: string;
};

function paymentLabel(item: StudentEnrollment, currency: string): string | null {
  if (!item.payment_method || item.payment_method === "gratuit") return null;
  const method = item.payment_method === "ecomfy_pay" ? "Ecomfy Pay" : item.payment_method;
  const unit = currency === "XOF" ? "FCFA" : currency;
  const amount = item.amount_paid ? `${Number(item.amount_paid).toLocaleString("fr-FR")} ${unit}` : null;
  return [amount, method, item.transaction_reference && `réf. ${item.transaction_reference}`].filter(Boolean).join(" · ");
}

/** Élèves d'une formation : paiement manuel et envoi, renvoi des accès, coupure, suppression. */
export function CourseStudents({ courseId, courseTitle, price, currency }: { courseId: string; courseTitle: string; price: number; currency: string }) {
  const [studentName, setStudentName] = useState("");
  const [studentEmail, setStudentEmail] = useState("");
  const [amount, setAmount] = useState(String(Math.round(price)));
  const [method, setMethod] = useState(price > 0 ? "" : OFFERED);
  const [reference, setReference] = useState("");
  const [search, setSearch] = useState("");
  const [sending, setSending] = useState(false);
  const [actionKey, setActionKey] = useState<string | null>(null);

  const list = usePagedList<StudentEnrollment>({
    filterKey: courseId,
    search,
    pageSize: STUDENTS_PAGE_SIZE,
    fetchPage: ({ page, pageSize, search: term }) => {
      let query = supabase
        .from("enrollments")
        .select("id, student_name, student_email, payment_status, payment_method, amount_paid, transaction_reference, created_at", { count: "exact" })
        .eq("course_id", courseId);
      const filter = searchFilter(["student_name", "student_email", "transaction_reference"], term);
      if (filter) query = query.or(filter);
      const ordered = query.order("created_at", { ascending: false }).order("id");
      return readPage<StudentEnrollment>(page, pageSize, (from, to) => ordered.range(from, to));
    },
  });

  const getStatusBadge = (paymentStatus: string) => {
    if (paymentStatus === "paid") {
      return <Badge>Accès actif</Badge>;
    }

    if (paymentStatus === "revoked") {
      return <Badge variant="destructive">Accès coupé</Badge>;
    }

    return <Badge variant="secondary">En attente</Badge>;
  };

  const offered = method === OFFERED;
  const unit = currency === "XOF" ? "FCFA" : currency;

  const handleSend = async () => {
    const trimmedName = studentName.trim();
    const trimmedEmail = studentEmail.trim().toLowerCase();

    if (!trimmedName || !trimmedEmail) {
      toast.error("Veuillez remplir le nom et l'email");
      return;
    }

    if (!method) {
      toast.error("Choisissez le moyen de paiement");
      return;
    }
    const paid = offered ? 0 : Number(amount);
    if (!offered && !(paid > 0)) {
      toast.error("Indiquez le montant reçu");
      return;
    }

    setSending(true);
    try {
      const { data: recorded, error: recordError } = await db.rpc("record_manual_course_payment", {
        p_course_id: courseId,
        p_student_name: trimmedName,
        p_student_email: trimmedEmail,
        p_amount: paid,
        p_method: method,
        p_reference: reference.trim() || null,
      });

      if (recordError) throw recordError;
      const enrollment = { id: (recorded as { enrollment_id: string }).enrollment_id };

      const response = await supabase.functions.invoke("create-student-account", {
        body: {
          enrollmentId: enrollment.id,
          courseId,
          studentEmail: trimmedEmail,
          studentName: trimmedName,
        },
      });

      if (response.error) {
        throw response.error;
      }

      const result = response.data as { success?: boolean; message?: string } | null;

      if (result?.success) {
        toast.success(result.message || "Formation envoyée avec succès.");
      } else {
        toast.error(result?.message || "Compte créé, mais l'email n'a pas pu être envoyé.");
      }

      setStudentName("");
      setStudentEmail("");
      setReference("");
      list.reload();
    } catch (error) {
      toast.error(errorMessage(error, "Erreur lors de l'envoi"));
      console.error(error);
    } finally {
      setSending(false);
    }
  };

  const runStudentAction = async (
    enrollmentId: string,
    action: "revoke" | "restore" | "delete",
    successMessage?: string,
  ) => {
    setActionKey(`${action}-${enrollmentId}`);

    try {
      const response = await supabase.functions.invoke("manage-student-access", {
        body: {
          enrollmentId,
          action,
        },
      });

      // Handle FunctionsHttpError - read body from error context
      if (response.error) {
        let errorMsg = "Action impossible";
        try {
          // Try to get the response body from the error
          const errorData = response.data || (response.error as { context?: { error?: string } }).context;
          if (errorData?.error) {
            errorMsg = errorData.error;
          }
        } catch { /* le message par défaut suffit */ }
        toast.error(errorMsg);
        console.error("manage-student-access error:", response.error, response.data);
        return;
      }

      const result = response.data as { success?: boolean; message?: string; error?: string } | null;

      if (!result?.success) {
        toast.error(result?.error || result?.message || "Action impossible");
        return;
      }

      toast.success(successMessage || result.message || "Action effectuée");
      list.reload();
    } catch (error) {
      toast.error(errorMessage(error, "Action impossible"));
      console.error(error);
    } finally {
      setActionKey(null);
    }
  };

  const handleResend = async (enrollment: StudentEnrollment) => {
    setActionKey(`resend-${enrollment.id}`);

    try {
      const response = await supabase.functions.invoke("create-student-account", {
        body: {
          enrollmentId: enrollment.id,
          courseId,
          studentEmail: enrollment.student_email,
          studentName: enrollment.student_name,
          resend: true,
        },
      });

      if (response.error) {
        throw response.error;
      }

      const result = response.data as { success?: boolean; message?: string } | null;

      if (result?.success) {
        toast.success(result.message || "Accès renvoyés avec succès.");
      } else {
        toast.error(result?.message || "Le renvoi a échoué.");
      }
    } catch (error) {
      toast.error(errorMessage(error, "Le renvoi a échoué."));
      console.error(error);
    } finally {
      setActionKey(null);
    }
  };

  const handleDelete = async (enrollmentId: string) => {
    const confirmed = window.confirm("Voulez-vous vraiment supprimer cet étudiant de cette formation ?");

    if (!confirmed) {
      return;
    }

    await runStudentAction(enrollmentId, "delete");
  };

  return (
    <div className="space-y-6">
      <Card className="border-primary/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Send className="h-5 w-5 text-primary" />
            Enregistrer un paiement manuel
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Règlement reçu hors de la plateforme pour <strong>{courseTitle}</strong> : l'accès est ouvert et envoyé par e-mail.
          </p>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Nom de l'étudiant</Label>
              <Input
                placeholder="Ex: Jean Dupont"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Email de l'étudiant</Label>
              <Input
                type="email"
                placeholder="ex: jean@email.com"
                value={studentEmail}
                onChange={(e) => setStudentEmail(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label>Moyen de paiement</Label>
              <Select value={method} onValueChange={setMethod}>
                <SelectTrigger aria-label="Moyen de paiement"><SelectValue placeholder="Choisir" /></SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((name) => <SelectItem key={name} value={name}>{name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="manual-amount">Montant reçu ({unit})</Label>
              <Input
                id="manual-amount"
                inputMode="numeric"
                disabled={offered}
                value={offered ? "0" : amount}
                onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
              />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="manual-reference">Référence (facultatif)</Label>
              <Input
                id="manual-reference"
                placeholder="Numéro de transaction ou de reçu"
                maxLength={100}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>
          </div>
          <Button
            className="mt-4"
            onClick={handleSend}
            disabled={sending || !studentName.trim() || !studentEmail.trim()}
          >
            {sending ? (
              <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Envoi en cours...</>
            ) : (
              <><Send className="h-4 w-4 mr-2" /> Enregistrer et envoyer l'accès</>
            )}
          </Button>
        </CardContent>
      </Card>

      <div>
        <h3 className="text-lg font-semibold mb-2">
          Étudiants inscrits ({list.total})
        </h3>
        <p className="text-sm text-muted-foreground mb-4">
          Vous pouvez renvoyer les accès, couper l'accès, le réactiver ou supprimer l'étudiant de cette formation.
        </p>
        <div className="relative mb-3">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" aria-label="Rechercher un étudiant" placeholder="Nom, e-mail ou référence" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {list.loading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : list.error ? (
          <Card>
            <CardContent className="py-8 text-center text-muted-foreground">
              Impossible de charger les étudiants.{" "}
              <Button variant="link" className="p-0 h-auto" onClick={list.reload}>Réessayer</Button>
            </CardContent>
          </Card>
        ) : list.rows.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-muted-foreground">
              {list.search ? "Aucun étudiant ne correspond à cette recherche" : "Aucun étudiant inscrit à cette formation"}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {list.rows.map((enrollment) => (
              <Card key={enrollment.id}>
                <CardContent className="py-4 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                  <div className="min-w-0">
                    <div className="font-medium break-words">{enrollment.student_name}</div>
                    <div className="text-sm text-muted-foreground break-all">{enrollment.student_email}</div>
                    <div className="text-xs text-muted-foreground mt-1">
                      Ajouté le {format(new Date(enrollment.created_at), "dd MMM yyyy", { locale: fr })}
                    </div>
                    {paymentLabel(enrollment, currency) && (
                      <div className="text-xs text-muted-foreground mt-1 break-words">{paymentLabel(enrollment, currency)}</div>
                    )}
                  </div>

                  <div className="flex flex-col items-start gap-2 xl:items-end">
                    {getStatusBadge(enrollment.payment_status)}
                    <div className="flex flex-wrap gap-2 xl:justify-end">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleResend(enrollment)}
                        disabled={actionKey !== null}
                      >
                        {actionKey === `resend-${enrollment.id}` ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Send className="h-4 w-4 mr-2" />
                        )}
                        Renvoyer
                      </Button>

                      {enrollment.payment_status === "paid" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => runStudentAction(enrollment.id, "revoke")}
                          disabled={actionKey !== null}
                        >
                          {actionKey === `revoke-${enrollment.id}` ? (
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          ) : (
                            <EyeOff className="h-4 w-4 mr-2" />
                          )}
                          Couper l'accès
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => runStudentAction(
                            enrollment.id,
                            "restore",
                            // Même action côté serveur : seuls les libellés distinguent une première validation d'une réactivation.
                            enrollment.payment_status === "revoked" ? undefined : "Inscription validée.",
                          )}
                          disabled={actionKey !== null}
                        >
                          {actionKey === `restore-${enrollment.id}` ? (
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          ) : (
                            <Eye className="h-4 w-4 mr-2" />
                          )}
                          {enrollment.payment_status === "revoked" ? "Réactiver l'accès" : "Valider l'inscription"}
                        </Button>
                      )}

                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => handleDelete(enrollment.id)}
                        disabled={actionKey !== null}
                      >
                        {actionKey === `delete-${enrollment.id}` ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4 mr-2" />
                        )}
                        Supprimer
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
        <ListPagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} disabled={list.loading} />
      </div>
    </div>
  );
}
