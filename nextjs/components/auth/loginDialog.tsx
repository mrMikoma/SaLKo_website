"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogBackdrop, DialogPanel } from "@headlessui/react";
import Login from "@/components/auth/login";
import XCrossIcon from "@/components/icons/xCross";

/**
 * The login over the front page: for a visitor who asked for a member page
 * and for a Google login that failed (app/page.tsx). Closing it leaves them
 * on the front page.
 */
const LoginDialog = ({ target, notice }: { target: string; notice: string | null }) => {
  const [open, setOpen] = useState(true);
  const router = useRouter();
  const close = () => {
    setOpen(false);
    router.replace("/", { scroll: false });
  };

  return (
    <Dialog open={open} onClose={close} aria-label="Kirjaudu sisään" className="relative z-[80] font-finlandica">
      <DialogBackdrop className="fixed inset-0 bg-sblack/70" />
      <div className="fixed inset-0 overflow-y-auto">
        <div className="flex min-h-full items-center justify-center p-4">
          <DialogPanel className="relative w-full max-w-lg rounded-2xl border-2 border-sred/30 bg-sblued shadow-2xl">
            <button
              type="button"
              onClick={close}
              aria-label="Sulje"
              className="absolute top-3 right-3 z-10 text-swhite hover:text-sred transition-colors duration-200"
            >
              <XCrossIcon size={36} />
            </button>
            {notice ? (
              <p role="alert" className="mx-6 mt-14 rounded-lg border border-sred/50 bg-sred/10 p-3 text-center font-medium text-swhite">
                {notice}
              </p>
            ) : (
              target !== "/" && (
                <p className="mx-6 mt-14 text-center text-swhite">Sivu on vain jäsenille. Kirjaudu sisään jatkaaksesi.</p>
              )
            )}
            <Login redirectTo={target} />
          </DialogPanel>
        </div>
      </div>
    </Dialog>
  );
};

export default LoginDialog;
