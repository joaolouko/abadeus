"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../lib/authContext";
import { Lock, Mail, Loader2, ArrowRight, ShieldCheck } from "lucide-react";
import Alert from "../../components/Alert";
import BrandLogo from "../../components/BrandLogo";

export default function LoginPage() {
  const router = useRouter();
  const { user, token, login } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (token && user) {
      router.push(user.role === "CLIENT" ? "/portal" : "/dashboard");
    }
  }, [token, user, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage("");

    if (!email.trim()) {
      setErrorMessage("Por favor, informe seu email.");
      return;
    }
    if (!password) {
      setErrorMessage("Por favor, informe sua senha.");
      return;
    }

    setIsLoading(true);
    try {
      await login(email.trim(), password);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Falha na autenticação.";
      setErrorMessage(message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleFillDemo = (demoEmail: string, demoPass: string) => {
    setEmail(demoEmail);
    setPassword(demoPass);
    setErrorMessage("");
  };

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[1.1fr_1fr]">
      {/* Painel institucional, no estilo do banner de abadeus.org.br */}
      <section className="bg-abadeus-hero relative hidden flex-col justify-between overflow-hidden p-12 text-white lg:flex">
        <BrandLogo caption="Gestão de Espaços" size="lg" />
        <div className="max-w-lg">
          <h1 className="text-4xl leading-tight font-medium">
            Espaços que <strong className="font-bold">transformam</strong>
          </h1>
          <p className="mt-5 text-sm leading-relaxed text-white/80">
            Coworking, salas de reunião e laboratórios multidisciplinares a serviço da inovação social.
            Consulte a agenda, solicite reservas e acompanhe as aprovações em um só lugar.
          </p>
          <p className="mt-4 text-sm text-white/60">
            Educação / Inclusão Digital / Inclusão Produtiva / Qualificação Profissional / Empreendedorismo
          </p>
        </div>
        <p className="text-xs text-white/40">Abadeus · Centro de Inovação Social</p>
      </section>

      <main className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <div className="bg-abadeus-hero rounded-xl p-5">
              <BrandLogo caption="Gestão de Espaços" />
            </div>
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-950">Acesse sua conta</h2>
          <p className="mt-1 mb-8 text-sm text-slate-500">Entre com suas credenciais para continuar.</p>

          {errorMessage && (
            <div className="mb-6">
              <Alert type="error" message={errorMessage} onClose={() => setErrorMessage("")} />
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="mb-2 block text-xs font-semibold tracking-wider text-slate-700 uppercase">
                E-mail
              </label>
              <div className="relative">
                <Mail size={18} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seu.email@empresa.com"
                  disabled={isLoading}
                  required
                  className="w-full rounded-md border border-slate-200 bg-slate-50 py-3 pr-4 pl-10 text-sm text-slate-800 transition-all placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold tracking-wider text-slate-700 uppercase">
                Senha
              </label>
              <div className="relative">
                <Lock size={18} className="absolute top-1/2 left-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  disabled={isLoading}
                  required
                  className="w-full rounded-md border border-slate-200 bg-slate-50 py-3 pr-4 pl-10 text-sm text-slate-800 transition-all placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-md bg-brand-coral px-4 py-3.5 text-xs font-bold tracking-wide text-white uppercase shadow-md shadow-brand-coral/30 transition-colors hover:bg-brand-coral-dark disabled:opacity-50"
            >
              {isLoading ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  <span>Autenticando...</span>
                </>
              ) : (
                <>
                  <span>Entrar no sistema</span>
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>

          {/* Atalho com a conta de demonstração */}
          <div className="mt-8 border-t border-slate-100 pt-6">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-slate-600">
              <ShieldCheck size={16} className="text-blue-600" />
              <span>Acesso rápido para avaliação:</span>
            </div>
            <button
              type="button"
              onClick={() => handleFillDemo("joao@email.com", "123456")}
              className="flex w-full items-center justify-between rounded-md border border-blue-100 bg-blue-50/50 p-2.5 text-left transition-colors hover:bg-blue-50"
            >
              <div>
                <p className="text-xs font-semibold text-blue-900">joao@email.com</p>
                <p className="font-mono text-[11px] text-blue-700">Senha: 123456</p>
              </div>
              <span className="text-[11px] font-medium text-blue-600 underline">Preencher</span>
            </button>
          </div>

          <p className="mt-8 text-center text-xs text-slate-400">Abadeus · Gestão de Espaços &copy; 2026</p>
        </div>
      </main>
    </div>
  );
}
