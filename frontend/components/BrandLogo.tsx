import React from "react";
import Image from "next/image";
import logo from "../public/abadeus-logo.png";
import mark from "../public/abadeus-mark.png";

interface BrandLogoProps {
  /** Texto pequeno ao lado do logo (ex.: "Portal do solicitante"). */
  caption?: string;
  /** "dark" para fundos marinho (legenda clara); "light" para fundos claros. */
  tone?: "dark" | "light";
  /**
   * "md": versão horizontal compacta (símbolo + nome), para menus e cabeçalhos.
   * "lg": logo oficial completo (símbolo sobre o nome), para telas de entrada.
   */
  size?: "md" | "lg";
  /** Na versão "md": legenda ao lado (padrão) ou abaixo do logo, para espaços estreitos. */
  captionPosition?: "side" | "below";
}

/**
 * Logo da Abadeus — Centro de Inovação Social. O texto do logo é cinza, por isso fica sempre
 * sobre um cartão branco, como no cabeçalho de abadeus.org.br.
 */
export default function BrandLogo({
  caption,
  tone = "dark",
  size = "md",
  captionPosition = "side",
}: BrandLogoProps) {
  const captionNode = caption && (
    <span
      className={`text-xs font-medium leading-tight ${tone === "dark" ? "text-white/70" : "text-slate-500"}`}
    >
      {caption}
    </span>
  );

  if (size === "lg") {
    return (
      <span className="flex flex-col items-start gap-3">
        <span className="rounded-xl bg-white p-3 shadow-lg shadow-black/20">
          <Image src={logo} alt="Abadeus — Centro de Inovação Social" className="h-32 w-32" priority />
        </span>
        {captionNode}
      </span>
    );
  }

  return (
    <span
      className={
        captionPosition === "below" ? "flex flex-col items-start gap-1.5" : "flex items-center gap-3"
      }
    >
      <span className="flex shrink-0 items-center gap-2 rounded-md bg-white py-1.5 pr-3 pl-1.5 shadow-sm ring-1 ring-black/5">
        <Image src={mark} alt="" className="h-9 w-9" priority />
        <span className="flex flex-col">
          <strong className="text-[17px] leading-none font-semibold tracking-wide text-brand-gray">
            ABADEUS
          </strong>
          <span className="mt-0.5 text-[7.5px] leading-tight font-medium tracking-wide text-brand-gray uppercase">
            Centro de Inovação Social
          </span>
        </span>
      </span>
      {captionNode}
    </span>
  );
}
