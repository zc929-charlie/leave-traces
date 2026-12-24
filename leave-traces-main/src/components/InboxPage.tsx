import { useState } from 'react';
import type { FormEvent } from 'react';
import { Bell, Camera, Inbox, Loader2, Mail } from 'lucide-react';
import { useNotifications } from '../hooks/use-notifications';
import { useCandidates, type CandidateFilter } from '../hooks/use-candidates';
import { useLetters } from '../hooks/use-letters';

type Tab = 'notifications' | 'candidates' | 'letters';

const candidateLabels: Record<CandidateFilter, string> = {
  pending: '待处理',
  confirmed: '已确认',
  ignored: '已忽略',
  expired: '已过期',
  all: '全部',
};

function statusLabel(s: string): string {
  return candidateLabels[s as CandidateFilter] ?? s;
}

export default function InboxPage({
  isGuest = false,
  onMemoryChanged,
}: {
  isGuest?: boolean;
  onMemoryChanged: () => void;
}) {
  const [tab, setTab] = useState<Tab>('notifications');
  const notices = useNotifications();
  const candidates = useCandidates(onMemoryChanged);
  const letters = useLetters();

  const [letterContent, setLetterContent] = useState('');
  const [letterTime, setLetterTime] = useState('');
  const [letterError, setLetterError] = useState('');

  async function submitLetter(e: FormEvent) {
    e.preventDefault();
    setLetterError('');
    if (!letterContent.trim()) {
      setLetterError('请写下想对未来说的话');
      return;
    }
    if (!letterTime) {
      setLetterError('请选择投递时间');
      return;
    }
    try {
      await letters.create(letterContent.trim(), letterTime);
      setLetterContent('');
      setLetterTime('');
    } catch (e) {
      setLetterError(e instanceof Error ? e.message : '创建失败');
    }
  }

  const tabs = [
    { id: 'notifications' as const, label: '通知', icon: Bell, badge: notices.unread },
    { id: 'candidates' as const, label: '候选影像', icon: Camera, badge: 0 },
    { id: 'letters' as const, label: '未来信', icon: Mail, badge: 0 },
  ];

  if (isGuest) {
    return (
      <section className="page-enter inbox-page">
        <div className="inbox-panel inbox-guest">
          <Inbox size={30} />
          <h3>登录后查看你的收件箱</h3>
          <p>
            通知、候选影像确认和未来信都需要登录账号后才能使用。可在「我的」页面注册或登录，也可以先以访客身份浏览其他演示模块。
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="page-enter inbox-page">
      <nav className="inbox-tabs">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              className={tab === t.id ? 'active' : ''}
              onClick={() => setTab(t.id)}
            >
              <Icon size={17} />
              {t.label}
              {t.badge ? <span className="inbox-badge">{t.badge}</span> : null}
            </button>
          );
        })}
      </nav>

      {tab === 'notifications' && (
        <div className="inbox-panel">
          <div className="inbox-panel-head">
            <h3>通知中心</h3>
            <button
              className="text-button"
              onClick={notices.markAllRead}
              disabled={!notices.unread}
            >
              全部已读
            </button>
          </div>
          {notices.loading ? (
            <div className="data-state"><Loader2 className="spin" size={24} /></div>
          ) : notices.items.length === 0 ? (
            <div className="data-state"><Bell size={26} /><span>暂无通知</span></div>
          ) : (
            <ul className="notice-list">
              {notices.items.map((n) => (
                <li key={n.id} className={n.readAt ? 'notice read' : 'notice'}>
                  <div>
                    <strong>{n.title}</strong>
                    <p>{n.body}</p>
                    <small>{new Date(n.createdAt).toLocaleString('zh-CN')}</small>
                  </div>
                  {!n.readAt && (
                    <button
                      className="notice-read"
                      onClick={() => notices.markRead(n.id)}
                    >
                      标为已读
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'candidates' && (
        <div className="inbox-panel">
          <div className="inbox-panel-head"><h3>候选影像收件箱</h3></div>
          <div className="candidate-filters">
            {(Object.keys(candidateLabels) as CandidateFilter[]).map((s) => (
              <button
                key={s}
                className={candidates.filter === s ? 'active' : ''}
                onClick={() => candidates.changeFilter(s)}
              >
                {candidateLabels[s]}
              </button>
            ))}
          </div>
          <p className="candidate-hint">
            为保护隐私，确认前不展示清晰照片；确认后照片才进入你的相册。
          </p>
          {candidates.loading ? (
            <div className="data-state"><Loader2 className="spin" size={24} /></div>
          ) : candidates.items.length === 0 ? (
            <div className="data-state"><Inbox size={26} /><span>当前分类没有候选记录</span></div>
          ) : (
            <ul className="candidate-list">
              {candidates.items.map((c) => (
                <li key={c.id} className="candidate-item">
                  <div>
                    <strong>来自校园设备的候选影像</strong>
                    <p>
                      设备：{c.deviceId ? c.deviceId.slice(0, 8) : '未知'} ·
                      地点：{c.placeId ? c.placeId.slice(0, 8) : '未知'}
                    </p>
                    <small>
                      接收于 {new Date(c.createdAt).toLocaleString('zh-CN')} ·
                      状态：{statusLabel(c.matchStatus)}
                    </small>
                  </div>
                  {c.matchStatus === 'pending' && (
                    <div className="candidate-actions">
                      <button
                        className="secondary-button"
                        disabled={candidates.busy === c.id}
                        onClick={() => candidates.confirm(c.id)}
                      >
                        {candidates.busy === c.id ? (
                          <Loader2 className="spin" size={15} />
                        ) : null}
                        确认接收
                      </button>
                      <button
                        className="light-button"
                        disabled={candidates.busy === c.id}
                        onClick={() => candidates.ignore(c.id)}
                      >
                        忽略
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'letters' && (
        <div className="inbox-panel">
          <div className="inbox-panel-head"><h3>未来信</h3></div>
          <form className="letter-form" onSubmit={submitLetter}>
            <textarea
              rows={4}
              value={letterContent}
              onChange={(e) => setLetterContent(e.target.value)}
              placeholder="写一封信，交给未来某个时刻的自己…"
            />
            <div className="letter-form-row">
              <input
                type="datetime-local"
                value={letterTime}
                onChange={(e) => setLetterTime(e.target.value)}
              />
              <button
                className="primary-button"
                type="submit"
                disabled={letters.submitting}
              >
                封存这封信
              </button>
            </div>
            {letterError && <p className="form-error">{letterError}</p>}
          </form>
          {letters.loading ? (
            <div className="data-state"><Loader2 className="spin" size={24} /></div>
          ) : (
            <ul className="letter-list">
              {letters.items.map((l) => (
                <li key={l.id} className="letter-item">
                  {l.letterStatus === 'delivered' ? (
                    <div>
                      <strong>
                        已送达 ·{' '}
                        {new Date(
                          l.deliveredAt || l.deliverAt,
                        ).toLocaleDateString('zh-CN')}
                      </strong>
                      <p>{l.content}</p>
                    </div>
                  ) : (
                    <div>
                      <strong>
                        {l.letterStatus === 'waiting' ? '等待投递中' : '已取消'}
                      </strong>
                      <p className="letter-sealed">
                        正文将在 {new Date(l.deliverAt).toLocaleString('zh-CN')} 解锁
                      </p>
                      {l.letterStatus === 'waiting' && (
                        <button
                          className="light-button"
                          onClick={() => letters.cancel(l.id)}
                        >
                          取消这封信
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
