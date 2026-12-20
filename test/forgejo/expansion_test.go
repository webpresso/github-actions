package forgejo

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"code.forgejo.org/forgejo/runner/v13/act/jobparser"
	"code.forgejo.org/forgejo/runner/v13/act/model"
)

// Use the parser pinned by Forgejo 17.0.4. Job-level OIDC can disappear in
// expansion even when the source document parses and looks correct.
func TestReusableWorkflowExpansion(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	root := filepath.Dir(filepath.Dir(filepath.Dir(file)))
	const deploy = `
      verify_command: echo
      deploy_command: echo
      secret_profile: example
      secret_sink: example
      github_environment: example`
	for _, tc := range []struct{ name, job, inputs string }{
		{"cloudflare-preview", "preview", deploy + "\n      lane: preview_main"},
		{"cloudflare-production", "production", deploy},
		{"changesets-release", "release", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			caller := fmt.Sprintf(`on: push
jobs:
  caller:
    uses: webpresso/github-actions/.forgejo/workflows/%s.yml@aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
    with:
      install_command: echo%s
    secrets:
      wp_entitlement: ${{ secrets.TEST }}
`, tc.name, tc.inputs)
			fetch := func(_ *jobparser.Job, ref *model.NonLocalReusableWorkflowReference) ([]byte, error) {
				if ref.GitPlatform != "forgejo" || ref.Filename != tc.name+".yml" {
					return nil, fmt.Errorf("unexpected workflow: %s", ref.FilePath())
				}
				return os.ReadFile(filepath.Join(root, ref.FilePath()))
			}
			jobs, err := jobparser.Parse([]byte(caller), false, jobparser.EnableNamespaces(),
				jobparser.ExpandInstanceReusableWorkflows(fetch))
			if err != nil {
				t.Fatal(err)
			}
			seen := map[string]bool{}
			for _, job := range jobs {
				id, _ := job.Job()
				seen[id] = true
				if job.EnableOpenIDConnect != (id == tc.job) {
					t.Fatalf("unexpected OIDC grant on %s: %v", id, job.EnableOpenIDConnect)
				}
				if id == "caller" {
					got := jobparser.EvaluateWorkflowCallSecrets(&jobparser.EvaluateWorkflowCallSecretsArgs{
						CallerWorkflow: job,
						GitCtx:         &model.GithubContext{},
						CallerSecrets:  map[string]string{"TEST": "sentinel", "UNMAPPED": "ignored"},
					})
					if len(got) != 1 || got["WP_ENTITLEMENT"] != "sentinel" {
						t.Fatal("only the explicit caller mapping should reach the callee")
					}
				}
			}
			if len(jobs) != 2 || !seen["caller"] || !seen[tc.job] {
				t.Fatalf("unexpected expansion: %v", seen)
			}
		})
	}
}
