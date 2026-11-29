"use client";

import { createContext, useContext } from "react";

/**
 * Permite que o Header abra o menu lateral do layout administrativo.
 * Substitui o antigo React.cloneElement(children), que quebrava no carregamento completo da página
 * (o Next entrega `children` como nó "lazy" ainda não resolvido, e o clone ficava sem tipo).
 */
export const SidebarContext = createContext<{ openSidebar: () => void }>({ openSidebar: () => {} });

export function useSidebar() {
  return useContext(SidebarContext);
}
