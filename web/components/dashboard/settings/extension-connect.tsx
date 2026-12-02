"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useMe } from "@/hooks/use-me";
import { connectExtension, isExtensionInstalled } from "@/lib/extension";
import { Button } from "../../shared/button";
import { StatusWord } from "../../shared/status";

export function ExtensionConnect() {
  const cloudApplier = useMe().data?.plan.cloudApplier ?? false;
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [state, setState] = useState<"idle" | "connecting" | "connected" | "failed">("idle");

  useEffect(() => {
    let cancelled = false;
    isExtensionInstalled().then((ok) => !cancelled && setInstalled(ok));
    return () => {
      cancelled = true;
    };
  }, []);

  if (installed === false) {
    return (
      <div className="flex flex-col gap-2 text-sm text-body">
        <p className="font-medium text-ink">Extension not found in this browser</p>
        <p>Kairos is not on the Chrome Web Store yet. Contact us for the extension file and install steps.</p>
        <Link href="/contact" className="inline-flex min-h-11 items-center self-start text-ink underline underline-offset-4">
          Contact us
        </Link>
        {cloudApplier ? <p>The cloud applier on Pro and Max sends approved applications without the extension.</p> : null}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <Button
        disabled={installed === null || state === "connecting" || state === "connected"}
        onClick={async () => {
          setState("connecting");
          setState((await connectExtension()) ? "connected" : "failed");
        }}
      >
        {state === "connecting" ? "Connecting" : "Connect extension"}
      </Button>
      {state === "connected" ? <StatusWord tone="positive">Connected</StatusWord> : null}
      {state === "failed" ? (
        <p role="alert" className="text-sm text-bad">
          Could not connect. Make sure you are signed in, then try again.
        </p>
      ) : null}
    </div>
  );
}
