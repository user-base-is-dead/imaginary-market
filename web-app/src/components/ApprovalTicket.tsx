import type { TicketInfo } from '../api/types'
import { useLocale } from '../state/locale'
import Icon from './Icon'
import { openSupport } from './SupportChat'
import { TicketId } from './SupportThread'
import './ApprovalTicket.css'

/** The seller's side of an approval: its ticket's ID, how it stands, and the way into its chat in Support. */
export default function ApprovalTicket({ ticket }: { ticket: TicketInfo }) {
  const { t } = useLocale()
  const [label, tone] =
    ticket.outcome === 'approved'
      ? [t('Approved', 'मंज़ूर', '已通过'), 'good']
      : ticket.outcome === 'declined'
        ? [t('Declined', 'अस्वीकृत', '未通过'), 'bad']
        : ticket.status === 'closed'
          ? [t('Closed', 'बंद', '已关闭'), 'mute']
          : ticket.status === 'open'
            ? [t('Answered', 'जवाब मिला', '已回复'), 'good']
            : [t('Waiting for approval', 'मंज़ूरी का इंतज़ार', '等待审核'), 'wait']
  return (
    <div className="ticket">
      <span className={'status status--' + tone}>{label}</span>
      <TicketId id={ticket.id} />
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => openSupport(ticket.id)}>
        <Icon name="chat" size={16} /> {t('Open chat', 'चैट खोलें', '打开会话')}
      </button>
      {ticket.closeReason && (
        <p>
          <b>{t('Reason:', 'कारण:', '原因：')}</b> {ticket.closeReason}
        </p>
      )}
    </div>
  )
}
