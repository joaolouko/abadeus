"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Building2,
  CalendarCheck,
  Clock3,
  DoorOpen,
  Plus,
  RefreshCw,
  TrendingUp,
  Users,
} from "lucide-react";
import Header from "../../../components/Header";
import Alert from "../../../components/Alert";
import { useAuth } from "../../../lib/authContext";
import { dashboardService, type DashboardStats } from "../../../lib/services/dashboardService";
import { formatDateTime } from "../../../lib/formatters";
import type { BookingStatus } from "../../../lib/services/reservaService";

interface DashboardPageProps {
  onOpenSidebar?: () => void;
}
const statusLabel: Record<BookingStatus, string> = {
  PENDING: "Pendente",
  APPROVED: "Aprovada",
  REJECTED: "Rejeitada",
  CANCELLED: "Cancelada",
};
const statusClass: Record<BookingStatus, string> = {
  PENDING: "bg-amber-50 text-amber-700",
  APPROVED: "bg-emerald-50 text-emerald-700",
  REJECTED: "bg-rose-50 text-rose-700",
  CANCELLED: "bg-slate-100 text-slate-600",
};
const metricCard = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";

export default function DashboardPage({ onOpenSidebar }: DashboardPageProps) {
  const { user } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setStats(await dashboardService.getStats());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível carregar os indicadores.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  const isAdmin = user?.role === "ADMIN";
  const quickLinks = isAdmin
    ? [
        ["/agenda", "Abrir agenda"],
        ["/reservas", "Revisar reservas"],
        ["/bloqueios", "Criar bloqueio"],
        ["/espacos", "Novo espaço"],
        ["/usuarios", "Novo usuário"],
      ]
    : [
        ["/agenda", "Abrir agenda"],
        ["/reservas", "Revisar reservas"],
        ["/bloqueios", "Manutenção/evento"],
        ["/disponibilidades", "Horários disponíveis"],
      ];
  const peak = stats?.peakHours || [];
  const maxDemand = Math.max(1, ...peak.map((item) => item.reservations));
  return (
    <>
      <Header
        title="Painel operacional"
        subtitle="Indicadores reais do mês corrente, atualizados a partir das reservas e disponibilidades"
        onOpenSidebar={onOpenSidebar || (() => {})}
        actions={
          <button
            onClick={() => void load()}
            disabled={loading}
            aria-label="Atualizar indicadores"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
          >
            <RefreshCw size={17} className={loading ? "animate-spin" : ""} />
          </button>
        }
      />
      <main className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6">
        {error && <Alert type="error" message={error} onClose={() => setError("")} />}
        <section className="overflow-hidden rounded-3xl bg-abadeus-hero p-6 text-white sm:p-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-200">
                Resumo de {stats?.period?.start?.slice(0, 7) || "este mês"}
              </p>
              <h1 className="mt-2 text-2xl font-bold sm:text-3xl">
                Olá, {user?.name?.split(" ")[0] || "equipe"}
              </h1>
              <p className="mt-2 max-w-xl text-sm text-blue-100">
                Acompanhe a utilização dos ambientes, a fila de aprovação e os períodos de maior procura.
              </p>
            </div>
            <span className="rounded-full bg-white/10 px-3 py-2 text-xs font-semibold text-blue-100">
              Fuso {stats?.period?.timezone || "America/Sao_Paulo"}
            </span>
          </div>
        </section>
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {
              label: "Ocupação mensal",
              value: `${stats?.occupancyRate ?? 0}%`,
              detail: `${stats?.hoursUsed ?? 0} h aprovadas / ${stats?.availableHours ?? 0} h disponíveis`,
              icon: Activity,
              tone: "text-blue-700 bg-blue-50",
            },
            {
              label: "Reservas pendentes",
              value: stats?.pendingReservations ?? 0,
              detail: "Aguardando decisão da equipe",
              icon: Clock3,
              tone: "text-amber-700 bg-amber-50",
            },
            {
              label: "Horas aprovadas",
              value: `${stats?.hoursUsed ?? 0} h`,
              detail: "No mês corrente",
              icon: CalendarCheck,
              tone: "text-emerald-700 bg-emerald-50",
            },
            {
              label: "Espaços ativos",
              value: `${stats?.espacosAtivos ?? 0} / ${stats?.espacos ?? 0}`,
              detail: "Disponíveis para solicitação",
              icon: DoorOpen,
              tone: "text-violet-700 bg-violet-50",
            },
          ].map((card) => (
            <article key={card.label} className={metricCard}>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500">{card.label}</span>
                <span className={`rounded-xl p-2 ${card.tone}`}>
                  <card.icon size={18} />
                </span>
              </div>
              <div className="mt-4 text-3xl font-bold tracking-tight text-slate-950">
                {loading ? "—" : card.value}
              </div>
              <p className="mt-1 text-[11px] text-slate-500">{card.detail}</p>
            </article>
          ))}
        </section>
        <section className="grid gap-5 lg:grid-cols-[1.1fr_0.9fr]">
          <article className={metricCard}>
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-bold text-slate-900">Horários de maior demanda</h2>
                <p className="mt-1 text-xs text-slate-500">Reservas aprovadas por hora de início</p>
              </div>
              <TrendingUp size={19} className="text-blue-600" />
            </div>
            {loading ? (
              <div className="py-12 text-center text-xs text-slate-400">Carregando métricas…</div>
            ) : !peak.length ? (
              <div className="mt-6 rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">
                Ainda não há reservas aprovadas neste mês.
              </div>
            ) : (
              <div className="mt-6 space-y-4">
                {peak.map((item) => (
                  <div key={item.hour} className="grid grid-cols-[48px_1fr_34px] items-center gap-3">
                    <span className="font-mono text-xs font-bold text-slate-700">{item.hour}</span>
                    <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-blue-700 to-blue-400"
                        style={{ width: `${Math.max(8, (item.reservations / maxDemand) * 100)}%` }}
                      />
                    </div>
                    <span className="text-right text-xs font-semibold text-slate-600">
                      {item.reservations}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-5 border-t border-slate-100 pt-4 text-[11px] text-slate-400">
              Período {stats?.period?.start} a {stats?.period?.end}
            </div>
          </article>
          <article className={metricCard}>
            <h2 className="font-bold text-slate-900">Acesso rápido</h2>
            <p className="mt-1 text-xs text-slate-500">Ferramentas da operação diária</p>
            <div className="mt-4 grid gap-2">
              {quickLinks.map(([href, label]) => (
                <Link
                  key={href}
                  href={href}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-800"
                >
                  <span className="flex items-center gap-2">
                    <Plus size={15} className="text-blue-600" />
                    {label}
                  </span>
                  <span>→</span>
                </Link>
              ))}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-slate-50 p-3">
                <span className="text-[11px] text-slate-500">Empresas</span>
                <p className="mt-1 flex items-center gap-2 font-bold text-slate-800">
                  <Building2 size={15} className="text-slate-400" />
                  {stats?.empresas ?? 0}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3">
                <span className="text-[11px] text-slate-500">Usuários</span>
                <p className="mt-1 flex items-center gap-2 font-bold text-slate-800">
                  <Users size={15} className="text-slate-400" />
                  {stats?.usuarios ?? 0}
                </p>
              </div>
            </div>
          </article>
        </section>
        <section className={`${metricCard} overflow-hidden !p-0`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
            <div>
              <h2 className="font-bold text-slate-900">Reservas recentes</h2>
              <p className="mt-1 text-xs text-slate-500">Solicitações e aprovações mais recentes</p>
            </div>
            <Link
              href="/reservas"
              className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100"
            >
              Ver fila completa
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {loading ? (
              <p className="p-6 text-center text-xs text-slate-400">Carregando…</p>
            ) : !stats?.ultimasReservas.length ? (
              <p className="p-6 text-center text-xs text-slate-400">Nenhuma reserva cadastrada.</p>
            ) : (
              stats.ultimasReservas.map((booking) => (
                <div
                  key={booking.id}
                  className="grid gap-2 px-5 py-4 sm:grid-cols-[1fr_1fr_1.1fr_auto] sm:items-center"
                >
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{booking.space_name}</p>
                    <p className="text-[11px] text-slate-500">
                      {booking.user_name} · #{booking.id}
                    </p>
                  </div>
                  <p className="text-xs text-slate-600">{formatDateTime(booking.start_datetime)}</p>
                  <p className="text-xs text-slate-500">Até {formatDateTime(booking.end_datetime)}</p>
                  <span
                    className={`w-fit rounded-full px-2.5 py-1 text-[11px] font-bold ${statusClass[booking.status]}`}
                  >
                    {statusLabel[booking.status]}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </>
  );
}
