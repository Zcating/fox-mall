import { ReactNode } from "react";

import { assetUrl } from "../../../utils/asset-url";
import { AuthLanguageSelect } from "./auth-language-select";

type AuthLayoutProps = {
  children: ReactNode;
};

export const AuthLayout = ({ children }: AuthLayoutProps) => {
  return (
    <div className="flex h-dvh w-dvw overflow-hidden">
      <div className="relative hidden flex-1 items-center justify-center overflow-hidden bg-[linear-gradient(180deg,#0D2040_0%,#08172D_42%,#040A16_100%)] lg:flex">
        <div
          className="relative h-full max-w-full"
          style={{
            maskImage:
              "linear-gradient(to right, transparent, black 32px, black calc(100% - 32px), transparent)",
            WebkitMaskImage:
              "linear-gradient(to right, transparent, black 32px, black calc(100% - 32px), transparent)",
          }}
        >
          <img
            src={assetUrl("/onboarding/illustration.svg")}
            alt=""
            className="h-full w-auto max-w-full object-contain"
          />
        </div>
      </div>
      <div className="bg-ui-bg-base border-ui-border-base flex h-full w-full flex-col overflow-y-auto border-l lg:w-[584px] lg:shrink-0">
        <div className="flex justify-end px-8 pt-8 lg:px-14 lg:pt-12">
          <AuthLanguageSelect />
        </div>
        <div className="flex flex-1 flex-col px-8 pb-8 lg:px-14 lg:pb-12">
          {children}
        </div>
      </div>
    </div>
  );
};
