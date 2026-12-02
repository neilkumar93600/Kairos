"use client";

import Link from "next/link";
import { useState } from "react";
import { useMe } from "@/hooks/use-me";
import { Button } from "../../shared/button";
import { Skeleton } from "../../shared/skeleton";

function AddressRow({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <code className="min-w-0 max-w-full break-all rounded-input bg-sunk px-3 py-2 text-sm text-ink tabular-nums">{address || "Not set up yet"}</code>
      {address ? (
        <Button
          size="sm"
          variant="secondary"
          onClick={() =>
            navigator.clipboard
              .writeText(address)
              .then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              })
              .catch(() => {})
          }
        >
          {copied ? "Copied" : "Copy"}
        </Button>
      ) : null}
      <span role="status" className="sr-only">
        {copied ? "Address copied" : ""}
      </span>
    </div>
  );
}

/** Replies empty state: the address with Copy and the two short steps, so nobody has to leave the page. */
export function ForwardingQuick() {
  const { data } = useMe();
  if (!data) return <Skeleton className="h-24 w-full max-w-md" />;
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-4">
      <AddressRow address={data.forwardingAddress ?? ""} />
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-left text-sm text-body marker:text-faint marker:tabular-nums">
        <li>Copy your private address.</li>
        <li>Forward an employer&apos;s reply to it from your own mail.</li>
      </ol>
      <p className="text-sm text-faint">Kairos never reads your mailbox. It sees only what you forward.</p>
      <Link href="/settings/forwarding" className="inline-flex min-h-11 items-center text-sm text-ink underline underline-offset-4">
        Full setup help
      </Link>
    </div>
  );
}

/** The private address replies are forwarded to, plus the Gmail filter that does it. */
export function ForwardingAddress() {
  const { data } = useMe();
  if (!data) return <Skeleton className="h-40 w-full" />;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-start">
        <AddressRow address={data.forwardingAddress ?? ""} />
      </div>
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm text-body marker:text-faint marker:tabular-nums">
        <li>In Gmail, open Settings, then Forwarding and POP/IMAP, and add this address. Confirm it with the code Gmail sends.</li>
        <li>Create a filter for emails with words like &quot;application&quot;, &quot;interview&quot; or &quot;candidate&quot;.</li>
        <li>Choose &quot;Forward it to&quot; this address. Your inbox stays yours; we only see what the filter sends.</li>
      </ol>
    </div>
  );
}
