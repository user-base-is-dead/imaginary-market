import styles from './ChannelsPage.module.css'
import ChannelsIcon from '../../components/Icons/ChannelsIcon'
import EmptyState from '../../components/EmptyState/EmptyState'

function ChannelsPage() {
    return (
        <div className={styles.page}>
            <EmptyState icon={<ChannelsIcon />} title="No channels yet" hint="Create a channel with the button below, or find a public one to follow." />
        </div>
    )
}

export default ChannelsPage
