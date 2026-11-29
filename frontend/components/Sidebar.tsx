"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Building2,
  DoorOpen,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  Wrench,
  FileCode2,
  LogOut,
  X,
} from "lucide-react";
import { useAuth } from "../lib/authContext";
import BrandLogo from "./BrandLogo";

const navItems = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "Agenda", href: "/agenda", icon: CalendarRange },
  { name: "Reservas", href: "/reservas", icon: CalendarDays },
  { name: "Disponibilidades", href: "/disponibilidades", icon: CalendarCheck },
  { name: "Manutenção e eventos", href: "/bloqueios", icon: Wrench },
  { name: "Espaços", href: "/espacos", icon: DoorOpen },
  { name: "Empresas", href: "/empresas", icon: Building2 },
  { name: "Usuários", href: "/usuarios", icon: Users, adminOnly: true },
];

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const pathname = usePathname();
  const { user, logout } = useAuth();
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001";
  const visibleItems = navItems.filter((item) => !item.adminOnly || user?.role === "ADMIN");
  const roleName = user?.role === "ADMIN" ? "Administrador" : "Recepção";
  return (
    <>
      {isOpen && (
        <div className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-xs lg:hidden" onClick={onClose} />
      )}
      <aside
        className={`fixed bottom-0 left-0 top-0 z-50 flex w-64 flex-col bg-abadeus-hero text-white transition-transform duration-200 ease-in-out lg:translate-x-0 ${isOpen ? "translate-x-0" : "-translate-x-full"}`}
      >
        <div className="flex h-24 items-center justify-between border-b border-white/10 px-5">
          <Link href="/dashboard" className="flex items-center gap-3">
            <BrandLogo caption="Gestão de Espaços" captionPosition="below" />
          </Link>
          <button
            onClick={onClose}
            className="rounded-md p-1 text-white/60 hover:text-white lg:hidden"
            aria-label="Fechar menu"
          >
            <X size={20} />
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          <div className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-white/40">
            Operação
          </div>
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onClose}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${active ? "bg-brand-coral font-semibold text-white shadow-md shadow-black/20" : "text-white/75 hover:bg-white/10 hover:text-white"}`}
              >
                <Icon size={19} className={active ? "text-white" : "text-white/50"} />
                <span>{item.name}</span>
              </Link>
            );
          })}
          <div className="px-3 pb-2 pt-4 text-[11px] font-semibold uppercase tracking-wider text-white/40">
            Recursos da API
          </div>
          <a
            href={`${apiUrl}/api-docs`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-white/75 transition-colors hover:bg-white/10 hover:text-white"
          >
            <FileCode2 size={19} className="text-white/50" />
            <span>Swagger API Docs</span>
          </a>
        </nav>
        <div className="border-t border-white/10 p-3">
          <div className="flex items-center justify-between rounded-lg bg-white/10 p-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-coral text-xs font-semibold text-white">
                {user?.name ? user.name.charAt(0).toUpperCase() : "U"}
              </span>
              <div className="truncate">
                <p className="truncate text-xs font-semibold text-white">{user?.name || "Usuário"}</p>
                <p className="truncate text-[11px] text-white/50">{roleName}</p>
              </div>
            </div>
            <button
              onClick={() => void logout()}
              title="Encerrar sessão"
              aria-label="Encerrar sessão"
              className="shrink-0 rounded-md p-1.5 text-white/60 transition-colors hover:bg-white/10 hover:text-white"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
