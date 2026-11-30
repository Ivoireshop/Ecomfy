import React, { useState } from "react";
import { EcomfyPayment } from "@/types/ecomfyPay";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Search, CreditCard, ArrowDownRight, RefreshCw, CheckCircle2, XCircle, Clock } from "lucide-react";
import { PaymentMethodLogo } from "./PaymentMethodLogo";
import { ListPagination } from "@/components/ListPagination";
import { usePagedList } from "@/hooks/usePagedList";
import { ecomfyPayApi } from "@/lib/ecomfyPay";
import { paymentMethodLabel, paymentStatusLabel } from "@/lib/ecomfyPayLabels";

interface PaymentsTabProps {
  refreshKey: number;
  onRefresh: () => void;
  formatPrice: (amount: number) => string;
}

export const PaymentsTab: React.FC<PaymentsTabProps> = ({
  refreshKey,
  onRefresh,
  formatPrice,
}) => {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  const list = usePagedList<EcomfyPayment>({
    search,
    filterKey: statusFilter,
    refreshKey,
    fetchPage: (args) => ecomfyPayApi.getPaymentsPage({ ...args, status: statusFilter }),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm">
        <div className="relative w-full lg:flex-1 lg:max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par référence, client ou téléphone..."
            className="pl-9 h-10 text-xs rounded-xl border-slate-200"
          />
        </div>

        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          {["ALL", "SUCCEEDED", "PENDING", "FAILED"].map((st) => (
            <Button
              key={st}
              variant={statusFilter === st ? "default" : "outline"}
              size="sm"
              className={`h-9 px-3 text-xs font-semibold rounded-xl shrink-0 ${
                statusFilter === st ? "bg-[#0E7C66] text-white" : "border-slate-200 text-slate-700"
              }`}
              onClick={() => setStatusFilter(st)}
            >
              {st === "ALL" ? "Tous" : st === "SUCCEEDED" ? "Succès" : st === "PENDING" ? "En attente" : "Échoués"}
            </Button>
          ))}

          <Button
            variant="ghost"
            size="icon"
            className="h-9 w-9 text-slate-500 hover:text-slate-900 shrink-0"
            onClick={onRefresh}
            title="Rafraîchir"
          >
            <RefreshCw className="w-4 h-4" />
          </Button>
        </div>
      </div>

      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-sm overflow-hidden">
        {list.loading ? (
          <p className="text-center py-12 text-xs text-slate-500">Chargement des paiements…</p>
        ) : list.error ? (
          <div role="alert" className="text-center py-12 px-4 space-y-3">
            <p className="text-sm font-semibold text-rose-700">Impossible de charger les paiements.</p>
            <Button size="sm" variant="outline" onClick={list.reload}>Réessayer</Button>
          </div>
        ) : list.rows.length === 0 ? (
          <div className="text-center py-12 px-4">
            <CreditCard className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <p className="font-semibold text-slate-700 text-sm">Aucun paiement trouvé</p>
            <p className="text-xs text-slate-400 mt-1">
              Les paiements effectués par vos clients s'afficheront ici en temps réel.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Référence Interne</th>
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-4">Méthode</th>
                  <th className="py-3 px-4">Montant Brut</th>
                  <th className="py-3 px-4">Net Vendeur</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-4">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {list.rows.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                      {p.internal_reference}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">
                        {p.customer_name || "Client anonyme"}
                      </div>
                      <div className="text-[11px] text-slate-400 whitespace-nowrap">
                        {p.customer_phone || p.customer_email || "—"}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <PaymentMethodLogo id={p.payment_method_code || p.payment_method} size={28} />
                        <span className="font-semibold text-slate-800 whitespace-nowrap">
                          {paymentMethodLabel(p.payment_method)}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {formatPrice(p.amount)} FCFA
                    </td>
                    <td className="py-3 px-4 font-bold text-emerald-700 whitespace-nowrap">
                      +{formatPrice(p.net_merchant_amount)} FCFA
                    </td>
                    <td className="py-3 px-4">
                      <Badge className={`${paymentStatusLabel(p.status).className} border-0 gap-1 text-[10px] whitespace-nowrap`}>
                        {p.status === "SUCCEEDED" ? <CheckCircle2 className="w-3 h-3" /> : p.status === "FAILED" ? <XCircle className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                        {paymentStatusLabel(p.status).label}
                      </Badge>
                    </td>
                    <td className="py-3 px-4 text-slate-400 text-xs whitespace-nowrap">
                      {new Date(p.created_at).toLocaleString("fr-FR")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ListPagination page={list.page} pageSize={list.pageSize} total={list.total} onPageChange={list.setPage} disabled={list.loading} />
    </div>
  );
};
