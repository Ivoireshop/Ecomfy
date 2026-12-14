import { serveCors } from "../_shared/http.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.7.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

interface RequestBody {
  enrollmentId: string;
  action: "revoke" | "restore" | "delete";
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

serveCors("app", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");

    if (!authHeader) {
      console.error("No auth header");
      return jsonResponse({ success: false, error: "Non autorisé" });
    }

    const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const token = authHeader.replace("Bearer ", "");

    const {
      data: { user },
      error: userError,
    } = await serviceClient.auth.getUser(token);

    if (userError || !user) {
      console.error("Auth error:", userError?.message);
      return jsonResponse({ success: false, error: "Session invalide" });
    }

    const body = (await req.json()) as RequestBody;
    const enrollmentId = body.enrollmentId?.trim();
    const action = body.action;

    console.log("Action:", action, "EnrollmentId:", enrollmentId, "User:", user.id);

    if (!enrollmentId || !action) {
      return jsonResponse({ success: false, error: "Données manquantes" });
    }

    if (!["revoke", "restore", "delete"].includes(action)) {
      return jsonResponse({ success: false, error: "Action invalide" });
    }

    const { data: enrollment, error: enrollmentError } = await serviceClient
      .from("enrollments")
      .select("id, course_id, student_email, student_name")
      .eq("id", enrollmentId)
      .single();

    if (enrollmentError || !enrollment) {
      console.error("Enrollment not found:", enrollmentError?.message);
      return jsonResponse({ success: false, error: "Inscription introuvable" });
    }

    const { data: course, error: courseError } = await serviceClient
      .from("courses")
      .select("id, user_id")
      .eq("id", enrollment.course_id)
      .single();

    if (courseError || !course) {
      console.error("Course not found:", courseError?.message);
      return jsonResponse({ success: false, error: "Formation introuvable" });
    }

    // Auteur de la formation, ou fondateur / co-fondateur.
    const { data: canManage, error: rightsError } = await serviceClient.rpc("can_manage_course", {
      p_course_id: course.id,
      p_uid: user.id,
    });
    if (rightsError || canManage !== true) {
      console.error("Not allowed. Course:", course.id, "Request user:", user.id, rightsError?.message);
      return jsonResponse({ success: false, error: "Vous ne pouvez pas gérer cet étudiant" });
    }

    if (action === "revoke") {
      const { error: enrollmentUpdateError } = await serviceClient
        .from("enrollments")
        .update({ payment_status: "revoked", validated_at: null })
        .eq("id", enrollmentId);

      if (enrollmentUpdateError) {
        console.error("Revoke enrollment error:", enrollmentUpdateError.message);
        throw enrollmentUpdateError;
      }

      const { error: accessUpdateError } = await serviceClient
        .from("student_access")
        .update({ is_active: false })
        .eq("enrollment_id", enrollmentId);

      if (accessUpdateError) {
        console.error("Revoke access error:", accessUpdateError.message);
      }

      return jsonResponse({ success: true, message: "Accès retiré avec succès." });
    }

    if (action === "restore") {
      const { error: enrollmentUpdateError } = await serviceClient
        .from("enrollments")
        .update({ payment_status: "paid", validated_at: new Date().toISOString() })
        .eq("id", enrollmentId);

      if (enrollmentUpdateError) {
        console.error("Restore enrollment error:", enrollmentUpdateError.message);

        // Le trigger grant_student_access échoue (NOT NULL sur user_id) tant que l'étudiant n'a pas de compte
        if (enrollmentUpdateError.code === "23502") {
          return jsonResponse({
            success: false,
            error:
              "Cet étudiant n'a pas encore de compte. Utilisez « Renvoyer » pour créer son compte et lui envoyer ses accès.",
          });
        }
        throw enrollmentUpdateError;
      }

      const { error: accessUpdateError } = await serviceClient
        .from("student_access")
        .update({ is_active: true })
        .eq("enrollment_id", enrollmentId);

      if (accessUpdateError) {
        console.error("Restore access error:", accessUpdateError.message);
      }

      return jsonResponse({ success: true, message: "Accès réactivé avec succès." });
    }

    const { error: accessDeleteError } = await serviceClient
      .from("student_access")
      .delete()
      .eq("enrollment_id", enrollmentId);

    if (accessDeleteError) {
      console.error("Delete access error (non-blocking):", accessDeleteError.message);
    }

    const { error: enrollmentDeleteError } = await serviceClient
      .from("enrollments")
      .delete()
      .eq("id", enrollmentId);

    if (enrollmentDeleteError) {
      console.error("Delete enrollment error:", enrollmentDeleteError.message);
      throw enrollmentDeleteError;
    }

    console.log("Student deleted successfully:", enrollmentId);
    return jsonResponse({ success: true, message: "Étudiant supprimé de cette formation." });
  } catch (error) {
    console.error("Error:", error);
    const errorMessage = error instanceof Error ? error.message : "Une erreur est survenue";
    return jsonResponse({ success: false, error: errorMessage });
  }
});
