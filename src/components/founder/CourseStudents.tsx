import { useEffect, useState } from "react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";
import { Eye, EyeOff, Loader2, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

const errorMessage = (error: unknown, fallback: string) => (error as { message?: string } | null)?.message || fallback;

/** Élèves d'une formation : envoi, renvoi des accès, coupure, suppression. */
export function CourseStudents({ courseId, courseTitle }: { courseId: string; courseTitle: string }) {
  type StudentEnrollment = {
    id: string;
    student_name: string;
    student_email: string;
    payment_status: string;
    created_at: string;
  };

  const [studentName, setStudentName] = useState("");
  const [studentEmail, setStudentEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [enrollments, setEnrollments] = useState<StudentEnrollment[]>([]);
  const [loadingEnrollments, setLoadingEnrollments] = useState(true);
  const [actionKey, setActionKey] = useState<string | null>(null);

  useEffect(() => {
    setLoadingEnrollments(true);
    loadEnrollments();
  }, [courseId]);

  const loadEnrollments = async () => {
    try {
      const { data, error } = await supabase
        .from("enrollments")
        .select("id, student_name, student_email, payment_status, created_at")
        .eq("course_id", courseId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      setEnrollments((data || []) as StudentEnrollment[]);
    } catch (error) {
      console.error(error);
      toast.error("Impossible de charger les étudiants");
    } finally {
      setLoadingEnrollments(false);
    }
  };

  const getStatusBadge = (paymentStatus: string) => {
    if (paymentStatus === "paid") {
      return <Badge>Accès actif</Badge>;
    }

    if (paymentStatus === "revoked") {
      return <Badge variant="destructive">Accès coupé</Badge>;
    }

    return <Badge variant="secondary">En attente</Badge>;
  };

  const handleSend = async () => {
    const trimmedName = studentName.trim();
    const trimmedEmail = studentEmail.trim().toLowerCase();

    if (!trimmedName || !trimmedEmail) {
      toast.error("Veuillez remplir le nom et l'email");
      return;
    }

    const existingEnrollment = enrollments.find(
      (enrollment) => enrollment.student_email.trim().toLowerCase() === trimmedEmail
    );

    if (existingEnrollment) {
      toast.error("Cet étudiant est déjà inscrit. Utilisez les actions à droite pour gérer son accès.");
      return;
    }

    setSending(true);
    try {
      const { data: enrollment, error: insertError } = await supabase
        .from("enrollments")
        .insert({
          course_id: courseId,
          student_name: trimmedName,
          student_email: trimmedEmail,
          payment_status: "paid",
          validated_at: new Date().toISOString(),
        })
        .select()
        .single();

      if (insertError) throw insertError;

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
      loadEnrollments();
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
      loadEnrollments();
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
            Envoyer cette formation
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Ajoutez un étudiant à <strong>{courseTitle}</strong>, puis gérez ensuite son accès directement depuis la liste.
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
          </div>
          <Button
            className="mt-4"
            onClick={handleSend}
            disabled={sending || !studentName.trim() || !studentEmail.trim()}
          >
            {sending ? (
              <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Envoi en cours...</>
            ) : (
              <><Send className="h-4 w-4 mr-2" /> Envoyer la formation</>
            )}
          </Button>
        </CardContent>
      </Card>

      <div>
        <h3 className="text-lg font-semibold mb-2">
          Étudiants inscrits ({enrollments.length})
        </h3>
        <p className="text-sm text-muted-foreground mb-4">
          Vous pouvez renvoyer les accès, couper l'accès, le réactiver ou supprimer l'étudiant de cette formation.
        </p>
        {loadingEnrollments ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : enrollments.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-muted-foreground">
              Aucun étudiant inscrit à cette formation
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {enrollments.map((enrollment) => (
              <Card key={enrollment.id}>
                <CardContent className="py-4 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                  <div className="min-w-0">
                    <div className="font-medium break-words">{enrollment.student_name}</div>
                    <div className="text-sm text-muted-foreground break-all">{enrollment.student_email}</div>
                    <div className="text-xs text-muted-foreground mt-1">
                      Ajouté le {format(new Date(enrollment.created_at), "dd MMM yyyy", { locale: fr })}
                    </div>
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
      </div>
    </div>
  );
}
