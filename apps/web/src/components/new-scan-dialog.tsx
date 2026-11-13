import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { type FormEvent, useId, useRef, useState } from 'react';
import { StartScanError, startScan } from '../lib/api';
import { parseStoreAddress, startScanErrorReason } from '../lib/new-scan';
import { PlusIcon } from './icons';

const primaryButton =
  'inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-primary px-3.5 font-[inherit] text-sm font-semibold text-on-primary hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-60';
const secondaryButton =
  'h-9 cursor-pointer rounded-lg border border-border bg-card px-3.5 font-[inherit] text-sm font-semibold text-ink hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-60';

// The API's error code, or none when the request didn't reach it.
const errorCode = (error: Error) => (error instanceof StartScanError ? error.code : '');

// A "New scan" button that opens the dialog for scanning a store. Once the scan starts, it opens
// the scan's Overview, which shows the store being read.
export function NewScanButton() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  // Remounts the form each time the dialog opens, so it starts empty.
  const [opened, setOpened] = useState(0);

  const scan = useMutation({
    mutationFn: startScan,
    onSuccess: async (created) => {
      queryClient.setQueryData(['scans', created.id], created);
      await queryClient.invalidateQueries({ queryKey: ['scans'], exact: true });
      dialog.current?.close();
      await navigate({ to: '/scans/$scanId', params: { scanId: created.id } });
    },
  });

  const open = () => {
    scan.reset();
    setOpened((count) => count + 1);
    dialog.current?.showModal();
  };
  // Stays open while the scan is starting, so the merchant isn't taken to it unawares.
  const close = () => {
    if (!scan.isPending) dialog.current?.close();
  };

  return (
    <>
      <button type="button" onClick={open} className={primaryButton}>
        <PlusIcon size={16} />
        New scan
      </button>
      {/* Escape is handled by the dialog itself, through onCancel. */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the click only catches the backdrop */}
      <dialog
        ref={dialog}
        aria-labelledby="new-scan-title"
        onCancel={(event) => scan.isPending && event.preventDefault()}
        // A click on the backdrop lands on the dialog itself, outside its panel.
        onClick={(event) => event.target === dialog.current && close()}
        className="m-auto w-[calc(100%-32px)] max-w-[520px] rounded-xl border border-border bg-card p-0 text-ink backdrop:bg-[rgba(28,27,24,.6)]"
      >
        {opened > 0 && (
          <NewScanForm
            key={opened}
            pending={scan.isPending}
            error={scan.error && startScanErrorReason(errorCode(scan.error))}
            onSubmit={(url) => scan.mutate(url)}
            onCancel={close}
          />
        )}
      </dialog>
    </>
  );
}

function NewScanForm({
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  pending: boolean;
  error: string | null;
  onSubmit: (url: string) => void;
  onCancel: () => void;
}) {
  const ids = { address: useId(), addressHelp: useId(), allowed: useId() };
  const [address, setAddress] = useState('');
  const [allowed, setAllowed] = useState(false);
  // Problems show once the merchant has left the address field or tried to submit.
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const parsed = parseStoreAddress(address);
  const addressError = (touched || submitted) && !parsed.ok ? parsed.reason : null;
  const allowedError = submitted && !allowed;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (parsed.ok && allowed && !pending) onSubmit(parsed.url);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5 p-6">
      <div className="flex flex-col gap-1.5">
        <h2 id="new-scan-title" className="m-0 font-serif text-xl font-semibold tracking-[-0.01em]">
          Scan a store
        </h2>
        <p className="m-0 text-sm leading-normal text-pretty text-stone">
          We read its public pages to learn what it sells, at what prices, and who it's likely to
          appeal to.
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.address} className="text-sm font-semibold">
          Store address
        </label>
        <input
          id={ids.address}
          type="url"
          inputMode="url"
          autoComplete="url"
          autoCapitalize="none"
          spellCheck={false}
          // biome-ignore lint/a11y/noAutofocus: the dialog opens to take this one field
          autoFocus
          placeholder="yourstore.com"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          onBlur={() => address.trim() && setTouched(true)}
          disabled={pending}
          aria-invalid={addressError ? true : undefined}
          aria-describedby={ids.addressHelp}
          className={`h-10 w-full rounded-lg border bg-card px-3 font-[inherit] text-[15px] text-ink outline-none focus:ring-3 focus:ring-focus disabled:opacity-60 ${
            addressError ? 'border-brick focus:border-brick' : 'border-border focus:border-primary'
          }`}
        />
        <span
          id={ids.addressHelp}
          className={`text-[13px] ${addressError ? 'text-brick' : 'text-stone'}`}
        >
          {addressError ?? "Your store's home page. We add https:// if you leave it out."}
        </span>
      </div>

      <label htmlFor={ids.allowed} className="flex cursor-pointer items-start gap-2.5 text-sm">
        <input
          id={ids.allowed}
          type="checkbox"
          checked={allowed}
          onChange={(event) => setAllowed(event.target.checked)}
          disabled={pending}
          aria-invalid={allowedError ? true : undefined}
          className="mt-0.5 size-4 shrink-0 cursor-pointer accent-primary"
        />
        <span className="flex flex-col gap-0.5 leading-normal">
          I own this store or am authorised to test it.
          {allowedError && (
            <span className="text-[13px] text-brick">
              We can only scan stores you own or may test.
            </span>
          )}
        </span>
      </label>

      <p className="m-0 rounded-lg bg-hover px-3.5 py-3 text-[13px] leading-normal text-pretty text-stone">
        Reading the store takes a few minutes. We follow its robots.txt and visit slowly, and we
        never buy, sign in or fill in forms.
      </p>

      {error && (
        <p className="m-0 text-sm text-brick" role="alert">
          {error}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={onCancel} disabled={pending} className={secondaryButton}>
          Cancel
        </button>
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? 'Starting scan…' : 'Scan store'}
        </button>
      </div>
    </form>
  );
}
