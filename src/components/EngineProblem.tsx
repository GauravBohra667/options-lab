/** Shows why there is no answer, and offers a way out if the engine itself broke. */
export function EngineProblem({ message, fatal }: { message: string; fatal: boolean }) {
  return (
    <div className="engine-problem" role="alert">
      <p>{message}</p>
      {fatal && (
        <button type="button" className="quiet-button" onClick={() => location.reload()}>
          Reload the page
        </button>
      )}
    </div>
  )
}
