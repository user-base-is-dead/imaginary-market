import styles from './GroupsPage.module.css'
import GroupsIcon from '../../components/Icons/GroupsIcon'
import EmptyState from '../../components/EmptyState/EmptyState'

function GroupsPage() {
    return (
        <div className={styles.page}>
            <EmptyState icon={<GroupsIcon />} title="No groups yet" hint="Create a group with the button below, or find a public one to join." />
        </div>
    )
}

export default GroupsPage
