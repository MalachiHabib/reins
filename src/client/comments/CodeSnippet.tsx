import { useQuery } from '@tanstack/react-query';
import { ScanSearch } from 'lucide-react';
import { useContext } from 'react';

import type { LookSpot } from '@/review/model';
import { LookContext } from '@/client/looks/LookContext';

import { codeChunk } from '@/client/diff/fileView';
import { AskCode } from '@/client/rounds/AskCode';
import type { AppearanceSettings } from '@/client/settings/appearanceSettings';
import { fileTextQuery } from '@/client/api/fileService';
import { useReviewAddress } from '@/client/page/ReviewAddressContext';

export function CodeSnippet({
  file,
  start,
  end,
  syntaxTheme,
}: LookSpot & { syntaxTheme?: AppearanceSettings['syntaxTheme'] }) {
  const openLook = useContext(LookContext);
  const { data: text } = useQuery(fileTextQuery(useReviewAddress(), file, 'working'));
  const lines = text ? text.split('\n').slice(start - 1, end) : [];
  const chunk = lines.length > 0 && codeChunk(lines, start);
  const place = `${file}:${start}${end > start ? `-${end}` : ''}`;
  return (
    <figure className="my-2">
      <figcaption className="mb-1 font-mono text-[11px] text-github-text-muted">
        {openLook && chunk ? (
          <button
            type="button"
            title="Look closer at this code"
            onClick={() => openLook({ file, start, end })}
            className="flex max-w-full items-center gap-1 text-left hover:text-[#a371f7]"
          >
            <ScanSearch size={12} className="shrink-0" />
            <span className="break-all">{place}</span>
          </button>
        ) : (
          place
        )}
      </figcaption>
      {chunk && <AskCode chunks={[chunk]} file={file} syntaxTheme={syntaxTheme} />}
    </figure>
  );
}
