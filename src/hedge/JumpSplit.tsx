import { Amount } from '../components/Amount'
import { portion } from '../lib/format'

/** The same results, split by whether the share ever jumped. */
export function JumpSplit({ profits, jumps }: { profits: number[]; jumps: number[] }) {
  const groups = [
    { name: 'No jump', profits: profits.filter((_, i) => jumps[i] === 0) },
    { name: 'At least one jump', profits: profits.filter((_, i) => jumps[i]! > 0) },
  ]
  return (
    <table className="methods">
      <caption className="table-title">What the jumps did</caption>
      <thead>
        <tr>
          <th scope="col">Paths with</th>
          <th scope="col">Paths</th>
          <th scope="col">Made money</th>
          <th scope="col">Average</th>
        </tr>
      </thead>
      <tbody>
        {groups.map((group) => {
          const count = group.profits.length
          return (
            <tr key={group.name}>
              <th scope="row">{group.name}</th>
              <td>{count.toLocaleString('en-US')}</td>
              <td>{count ? portion(group.profits.filter((p) => p > 0).length / count) : 'None'}</td>
              <td>{count ? <Amount value={group.profits.reduce((sum, p) => sum + p, 0) / count} /> : 'None'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
