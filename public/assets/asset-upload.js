import { accountRowRegion } from './image-regions.mjs';

const number = new Intl.NumberFormat('ko-KR');
const maxPayload = 4_000_000;

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function cropAccountImage(image, region) {
  const canvas = element('canvas');
  const scale = Math.min(1, 1240 / region.width);
  canvas.width = Math.max(1, Math.round(region.width * scale));
  canvas.height = Math.max(1, Math.round(region.height * scale));
  canvas.getContext('2d').drawImage(image, region.x, region.y, region.width, region.height,
    0, 0, canvas.width, canvas.height);
  return canvas;
}

async function resize(file, edge, quality) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const ratio = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = element('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

class FamilyAssetUpload extends HTMLElement {
  connectedCallback() {
    if (this.shadowRoot) return;
    const root = this.attachShadow({ mode: 'open' });
    const style = element('style', `
      :host{display:block;margin-bottom:12px;color:inherit}
      [hidden]{display:none!important}
      dialog{color:#e5eefb;background:#111b2b;border:1px solid #33445c;border-radius:12px;width:min(620px,calc(100vw - 32px));max-height:86dvh;padding:18px;box-sizing:border-box}
      dialog::backdrop{background:#050912c9}
      button,input,select{font:inherit;color:inherit;background:#17263a;border:1px solid #516681;border-radius:7px;padding:7px;max-width:100%;box-sizing:border-box}
      button{cursor:pointer} button:disabled{opacity:.55;cursor:default}
      label{display:block;margin:10px 0} input{display:block;width:100%;margin-top:4px}
      .actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
      .row{padding:7px 0;border-bottom:1px solid #33445c;overflow-wrap:anywhere}
      .entry-heading{display:flex;align-items:center;gap:10px}
      .account-logo{width:36px;height:36px;object-fit:contain;border-radius:6px;flex-shrink:0}
      .entry-heading.with-preview{align-items:stretch;flex-direction:column}
      .account-row{display:block;width:100%;max-width:620px;height:auto;border-radius:6px}
      .row-preview-button{align-self:flex-start;max-width:100%;padding:0;overflow:hidden}
      .logo-button{padding:3px;flex-shrink:0;line-height:0}
      .logo-button:focus-visible{outline:2px solid #8cbfff;outline-offset:3px}
      .image-viewer{width:min(960px,calc(100vw - 24px))}
      .image-scroll{overflow:auto;max-height:64dvh;margin-top:12px}
      .source-image{display:block;max-width:100%;height:auto;margin:auto}
      .source-image.actual-size{max-width:none;margin:0}
      .row select{display:block;width:100%;margin-top:5px}
      h2{margin:0 0 10px;font-size:1.15rem}
      p{line-height:1.5}
    `);

    const open = element('button', '이미지로 데이터 업로드');
    const dialog = element('dialog');
    const viewer = element('dialog');
    viewer.className = 'image-viewer';
    const viewerTitle = element('h2', '로고 원본 확인');
    viewerTitle.id = 'asset-logo-title';
    viewer.setAttribute('aria-labelledby', viewerTitle.id);
    const sourceImage = element('img');
    sourceImage.className = 'source-image';
    const imageScroll = element('div');
    imageScroll.className = 'image-scroll';
    imageScroll.append(sourceImage);
    const zoom = element('button', '원본 크기로 확대');
    zoom.setAttribute('aria-pressed', 'false');
    zoom.addEventListener('click', () => {
      const expanded = sourceImage.classList.toggle('actual-size');
      zoom.textContent = expanded ? '화면에 맞추기' : '원본 크기로 확대';
      zoom.setAttribute('aria-pressed', String(expanded));
    });
    const viewerClose = element('button', '닫기');
    const showOriginal = element('button', '전체 원본 보기');
    let originalSource;
    let rowSource;
    let viewingOriginal = false;
    showOriginal.addEventListener('click', () => {
      viewingOriginal = !viewingOriginal;
      sourceImage.src = viewingOriginal ? originalSource : rowSource;
      showOriginal.textContent = viewingOriginal ? '계좌 항목만 보기' : '전체 원본 보기';
      sourceImage.classList.remove('actual-size');
      zoom.textContent = '원본 크기로 확대';
      zoom.setAttribute('aria-pressed', 'false');
      imageScroll.scrollTop = imageScroll.scrollLeft = 0;
    });
    viewerClose.addEventListener('click', () => viewer.close());
    const viewerActions = element('div');
    viewerActions.className = 'actions';
    viewerActions.append(zoom, showOriginal, viewerClose);
    viewer.append(viewerTitle, element('p', '업로드 이미지의 계좌 항목입니다. 확대해서 아이콘과 금액을 확인하세요.'), viewerActions, imageScroll);
    viewer.addEventListener('close', () => {
      sourceImage.removeAttribute('src');
      originalSource = rowSource = undefined;
    });
    const title = element('h2', '이미지로 데이터 업로드');
    title.id = 'asset-upload-title';
    dialog.setAttribute('aria-labelledby', title.id);
    const accessLabel = element('label', '비밀번호 (8자 이상)');
    const access = element('input');
    access.type = 'password';
    access.autocomplete = 'current-password';
    access.minLength = 8;
    access.maxLength = 256;
    accessLabel.append(access);
    const label = element('label', '계좌 스크린샷 (최대 8장)');
    const files = element('input');
    files.type = 'file';
    files.accept = 'image/*';
    files.multiple = true;
    label.append(files);
    const status = element('p');
    status.setAttribute('role', 'status');
    const content = element('div');
    const controls = element('div');
    controls.className = 'actions';
    const scan = element('button', '이미지 분석');
    const login = element('button', '로그인 · 30일 유지');
    const logout = element('button', '로그아웃');
    const review = element('button', '매칭 및 합계 검증');
    const save = element('button', '구글 시트에 업데이트');
    save.disabled = true;
    const close = element('button', '닫기');
    review.hidden = save.hidden = true;
    controls.append(login, logout, scan, review, save, close);
    dialog.append(title, accessLabel, label,
      element('p', '이미지를 OpenAI에 보내 잔액을 추출합니다. 계좌번호가 보이면 업로드 전에 가려 주세요.'),
      status, content, controls);
    root.append(style, open, dialog, viewer);

    let draft;
    let choices = [];
    let balanceInputs = [];
    let approval;
    let running = false;
    const showSession = (authenticated) => {
      accessLabel.hidden = login.hidden = authenticated;
      logout.hidden = scan.hidden = label.hidden = !authenticated;
      access.value = '';
      if (!authenticated) {
        draft = approval = undefined;
        choices = [];
        files.value = '';
        content.replaceChildren();
        review.hidden = save.hidden = true;
      }
    };
    showSession(false);
    const resetReview = () => {
      if (approval) status.textContent = '매칭이 바뀌었습니다. 합계를 다시 검증해 주세요.';
      approval = undefined;
      save.hidden = true;
      save.disabled = true;
      content.querySelector('[data-summary]')?.remove();
    };
    const request = async (stage, data) => {
      const response = await fetch('/api/asset-import', {
        method: 'POST', cache: 'no-store', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Asset-Request': '1',
          ...(stage === 'login' ? { 'X-Asset-Access': access.value.trim() } : {}) },
        body: JSON.stringify({ ...data, stage }),
      });
      const result = await response.json();
      if (response.status === 401) showSession(false);
      if (!response.ok) throw new Error(result.error || '서버 응답 오류');
      return result;
    };
    const run = (message, callback) => async () => {
      if (running) return;
      running = true;
      for (const control of [login, logout, scan, review, save, close, access, files, ...choices, ...balanceInputs.filter(Boolean)]) control.disabled = true;
      status.textContent = message;
      try {
        await callback();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        running = false;
        for (const control of [login, logout, scan, review, save, close, access, files, ...choices, ...balanceInputs.filter(Boolean)]) {
          control.disabled = control === save ? !approval : false;
        }
      }
    };

    open.addEventListener('click', () => {
      dialog.showModal();
      run('로그인 상태를 확인하는 중입니다.', async () => {
        const result = await request('session', {});
        showSession(result.authenticated);
        status.textContent = result.authenticated ? '로그인되어 있습니다. 이미지를 선택해 주세요.'
          : '한 번 로그인하면 이 브라우저에서 30일간 유지됩니다. 공용 기기에서는 사용 후 로그아웃해 주세요.';
      })();
    });
    login.addEventListener('click', run('로그인하는 중입니다.', async () => {
      if (!access.value.trim()) throw new Error('비밀번호를 입력해 주세요.');
      const result = await request('login', {});
      showSession(result.authenticated);
      status.textContent = '로그인했습니다. 이미지를 선택해 주세요.';
    }));
    logout.addEventListener('click', run('로그아웃하는 중입니다.', async () => {
      await request('logout', {});
      showSession(false);
      status.textContent = '로그아웃했습니다.';
    }));
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', event => { if (running) event.preventDefault(); });
    dialog.addEventListener('close', () => {
      if (viewer.open) viewer.close();
      access.value = files.value = status.textContent = '';
      content.replaceChildren();
      draft = approval = undefined;
      choices = [];
      review.hidden = save.hidden = true;
    });
    files.addEventListener('change', () => {
      draft = undefined;
      choices = [];
      review.hidden = true;
      resetReview();
      content.replaceChildren();
    });

    scan.addEventListener('click', run('이미지를 분석하는 중입니다.', async () => {
      const selected = Array.from(files.files);
      if (selected.length < 1 || selected.length > 8) throw new Error('이미지를 1~8장 선택해 주세요.');
      if (selected.some(file => file.size > 18_000_000)) throw new Error('사진 한 장은 18MB 이하여야 합니다.');
      const images = [];
      for (const file of selected) {
        try {
          images.push(await resize(file, 2800, .94));
        } catch {
          throw new Error('이 사진 형식을 열 수 없습니다. 스크린샷, JPG 또는 PNG를 선택해 주세요.');
        }
      }
      if (JSON.stringify(images).length > maxPayload) throw new Error('이미지가 너무 큽니다. 선택한 사진 수를 줄여 주세요.');
      resetReview();
      const uniqueImages = [...new Set(images)];
      draft = await request('extract', { images: uniqueImages });
      const sources = await Promise.all(uniqueImages.map(async src => {
        const image = new Image();
        image.src = src;
        await image.decode();
        return image;
      }));
      const dimensions = sources.map(image => ({ width: image.naturalWidth, height: image.naturalHeight }));
      const crops = draft.entries.map(entry => {
        const region = accountRowRegion(entry.row, entry.icon, dimensions);
        return region ? cropAccountImage(sources[region.imageIndex], region).toDataURL('image/jpeg', .95)
          : uniqueImages[entry.sourceImageIndex];
      });
      for (let start = 0; start < crops.length;) {
        let end = start;
        let bytes = 0;
        while (end < crops.length && end - start < 8 && bytes + crops[end].length < maxPayload - 10000) {
          bytes += crops[end].length;
          end++;
        }
        if (end === start) throw new Error('계좌 이미지가 너무 큽니다. 사진을 나누어 올려 주세요.');
        status.textContent = `계좌별 이미지와 금액을 다시 대조하는 중입니다. ${start + 1}~${end} / ${crops.length}`;
        const verified = await request('verify-images', { token: draft.token,
          entryIds: draft.entries.slice(start, end).map(entry => entry.id), images: crops.slice(start, end) });
        draft = { ...draft, ...verified };
        start = end;
      }
      content.replaceChildren();
      balanceInputs = [];
      choices = draft.entries.map((entry, index) => {
        const row = element('div');
        row.className = 'row';
        const valid = Number.isSafeInteger(entry.balance) && entry.currency === 'KRW';
        const heading = element('div');
        heading.className = 'entry-heading';
        const rowRegion = accountRowRegion(entry.row, entry.icon, dimensions);
        const region = rowRegion;
        if (rowRegion) heading.classList.add('with-preview');
        if (region) {
          const canvas = cropAccountImage(sources[region.imageIndex], region);
          const logo = element('img');
          logo.src = canvas.toDataURL('image/png');
          logo.alt = rowRegion ? `${entry.label} · 아이콘, 금액, 설명이 포함된 원본 계좌 항목` : `${entry.label} 로고 (업로드 이미지에서 추출)`;
          logo.className = rowRegion ? 'account-row' : 'account-logo';
          const logoButton = element('button');
          logoButton.className = rowRegion ? 'logo-button row-preview-button' : 'logo-button';
          logoButton.type = 'button';
          logoButton.title = '클릭하여 계좌 항목 확대 보기';
          logoButton.setAttribute('aria-label', `${entry.label} 계좌 항목 확대 보기`);
          logoButton.append(logo);
          logoButton.addEventListener('click', () => {
            viewerTitle.textContent = `${entry.label} · 계좌 항목 확인`;
            originalSource = sources[region.imageIndex].src;
            rowSource = logo.src;
            viewingOriginal = false;
            showOriginal.textContent = '전체 원본 보기';
            sourceImage.src = rowRegion ? logo.src : sources[region.imageIndex].src;
            sourceImage.alt = logo.alt;
            sourceImage.classList.remove('actual-size');
            zoom.textContent = '원본 크기로 확대';
            zoom.setAttribute('aria-pressed', 'false');
            imageScroll.scrollTop = imageScroll.scrollLeft = 0;
            viewer.showModal();
          });
          heading.append(logoButton);
        }
        heading.append(element('span', `${entry.label} · ${valid ? number.format(entry.balance) + '원' : '원화 잔액 확인 불가'}${entry.uncertain ? ' · 확인 필요' : ''}`));
        row.append(heading);
        if (entry.verification === 'review') {
          const amountText = value => Number.isSafeInteger(value) ? number.format(value) + '원' : '확인 불가';
          row.append(element('p', `이미지 대조 확인 필요 · 최초 추출 ${amountText(entry.extractedBalance)} / 이미지 재확인 ${amountText(entry.observedBalance)} (${entry.observedLabel || '계좌 확인 불가'}). 금액 또는 계좌 연결이 확실하지 않아 자동 적용하지 않습니다.`));
        }
        const select = element('select');
        const placeholder = element('option', '계좌 선택');
        placeholder.value = '';
        const skip = element('option', '이 항목 제외');
        skip.value = 'skip';
        select.append(placeholder, skip);
        for (const account of draft.accounts) {
          const option = element('option', account.label);
          option.value = String(account.id);
          select.append(option);
        }
        select.setAttribute('aria-label', `${entry.label} 계좌 선택`);
        if (entry.suggestedId !== undefined) select.value = String(entry.suggestedId);
        select.addEventListener('change', resetReview);
        row.append(select);
        if (!valid) {
          const amountLabel = element('label', '이미지를 확인하고 원화 잔액을 직접 입력해 주세요 (원)');
          const amount = element('input');
          amount.type = 'number';
          amount.step = '1';
          amount.placeholder = '원화 잔액';
          amount.setAttribute('aria-label', `${entry.label} 원화 잔액`);
          amount.addEventListener('input', resetReview);
          balanceInputs[index] = amount;
          amountLabel.append(amount);
          row.append(amountLabel);
        }
        content.append(row);
        return select;
      });
      for (const item of draft.totals) {
        content.append(element('p', `${item.label} · 10만 원 이하 제외 후 합계 ${number.format(item.amount)}원`));
      }
      review.hidden = choices.length === 0;
      status.textContent = (choices.length ? '각 이미지 항목에 해당하는 계좌를 확인해 주세요.' : '가져올 계좌가 없습니다.')
        + ' 이미지 대조를 통과하지 못한 항목은 원본을 확인하고 금액을 직접 입력해야 합니다.'
        + (draft.ignoredCount ? ` 10만 원 이하 ${draft.ignoredCount}개 항목을 제외했습니다.` : '')
        + (draft.duplicateCount ? ` 겹쳐 찍힌 동일 항목 ${draft.duplicateCount}개를 합쳤습니다.` : '')
        + ' 직접 입력한 원화 잔액도 10만 원 이하면 제외됩니다.';
    }));

    review.addEventListener('click', run('매칭과 합계를 검증하는 중입니다.', async () => {
      resetReview();
      if (!draft || choices.some(choice => !choice.value)) throw new Error('각 항목을 매칭하거나 제외해 주세요.');
      const mapping = choices.map(choice => choice.value === 'skip' ? null : Number(choice.value));
      const corrections = draft.entries.map((entry, index) => {
        const input = balanceInputs[index];
        if (!input || mapping[index] === null) return null;
        if (!input.value.trim() || !Number.isSafeInteger(input.valueAsNumber)) {
          throw new Error(`${entry.label}: 원화 잔액을 정수로 입력해 주세요.`);
        }
        return input.valueAsNumber;
      });
      const result = await request('review', { token: draft.token, mapping, corrections });
      const summary = element('section');
      summary.dataset.summary = '';
      for (const account of result.balances.filter(account => account.fromImage)) {
        const name = draft.accounts.find(item => item.id === account.id)?.label;
        summary.append(element('div', `${name} · ${number.format(account.priorBalance)}원 → ${number.format(account.balance)}원`));
      }
      summary.append(element('p', `업로드 대상 계좌 합계 · ${number.format(result.previousTotal)}원 → ${number.format(result.proposedTotal)}원`));
      content.append(summary);
      save.hidden = false;
      if (!result.readyForApproval) {
        status.textContent = result.issues.some(issue => issue.type === 'statement_total')
          ? '이미지에 표시된 합계와 매칭한 잔액이 일치하지 않습니다.'
          : '중복 계좌의 잔액이 다르거나 저장할 수 있는 계좌가 없습니다.';
        summary.append(element('p', '검증을 통과하지 못해 업데이트할 수 없습니다. 아래 항목을 수정하고 다시 검증해 주세요.'));
        for (const issue of result.issues) {
          const account = draft.accounts.find(item => item.id === issue.accountId);
          const entry = draft.entries.find(item => item.id === issue.entryId);
          const message = issue.type === 'conflicting_balance'
            ? `${account?.label ?? '동일 계좌'}: 서로 다른 잔액이 매칭되어 있습니다. 계좌 선택을 확인하거나 중복 항목을 제외해 주세요.`
            : issue.type === 'statement_total'
              ? '이미지의 합계와 선택한 계좌 금액이 일치하지 않습니다. 금액과 제외한 항목을 확인해 주세요.'
              : `${entry?.label ?? '계좌 항목'}: 계좌 선택과 원화 잔액을 확인해 주세요.`;
          summary.append(element('p', message));
        }
        if (!result.matchedCount) summary.append(element('p', '업데이트할 10만 원 초과 원화 계좌가 없습니다.'));
        return;
      }
      approval = result.token;
      const today = new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(new Date());
      summary.append(element('p', `검증 완료. 업데이트 버튼을 누르면 오늘(${today}) 날짜로 시트 마지막 기록 다음 행에 추가합니다. 선택하지 않은 계좌와 수식은 이전 행에서 이어집니다.`));
      status.textContent = `${result.matchedCount}개 계좌 검증 완료. 나머지 계좌는 이전 값을 유지합니다.`;
    }));

    save.addEventListener('click', run('승인된 잔액을 저장하는 중입니다.', async () => {
      if (!approval) return;
      const token = approval;
      resetReview();
      const result = await request('commit', { token });
      status.textContent = `${result.row}행에 저장했습니다. 자산현황을 갱신합니다.`;
      window.location.reload();
    }));
  }
}
customElements.define('family-asset-upload', FamilyAssetUpload);
