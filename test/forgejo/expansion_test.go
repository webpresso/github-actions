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

func TestProductionOwnerJobName(t *testing.T) {
	_, file, _, _ := runtime.Caller(0)
	root := filepath.Dir(filepath.Dir(filepath.Dir(file)))
	const callerSHA = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
	const call = `on: push
jobs:
  publish:
    uses: webpresso/github-actions/.forgejo/workflows/cloudflare-production.yml@aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
    with:
      install_command: echo
      verify_command: echo
      deploy_command: echo
      secret_profile: example
      secret_sink: example
      github_environment: example
`
	check := func(t *testing.T, owner *string, release, want string) {
		t.Helper()
		caller := call
		if owner != nil {
			caller += fmt.Sprintf("      production_owner: %q\n", *owner)
		}
		if release != "" {
			caller += fmt.Sprintf("      release_version: %q\n", release)
		}
		fetch := func(_ *jobparser.Job, ref *model.NonLocalReusableWorkflowReference) ([]byte, error) {
			if ref.FilePath() != "./.forgejo/workflows/cloudflare-production.yml" {
				return nil, fmt.Errorf("unexpected workflow %s", ref.FilePath())
			}
			return os.ReadFile(filepath.Join(root, ref.FilePath()))
		}
		jobs, err := jobparser.Parse([]byte(caller), false, jobparser.WithGitContext(&model.GithubContext{Sha: callerSHA}), jobparser.EnableNamespaces(), jobparser.ExpandInstanceReusableWorkflows(fetch))
		if err != nil {
			t.Fatal(err)
		}
		for _, workflow := range jobs {
			id, job := workflow.Job()
			if id == "production" {
				if job.Name != want {
					t.Fatalf("got %q, want %q", job.Name, want)
				}
				return
			}
		}
		t.Fatal("missing expanded production job")
	}
	const suffix = "-${{ github.sha }}"
	for _, owner := range []string{"platform-api", "platform-web", "admin-api", "admin-web", "website", "dispatch", "uptime-checker", "merge-queue", "capability-host"} {
		t.Run(owner, func(t *testing.T) { check(t, &owner, owner+suffix, owner+"-"+callerSHA) })
	}
	t.Run("default", func(t *testing.T) { check(t, nil, "", "production") })
	t.Run("existing caller", func(t *testing.T) { check(t, nil, "platform-api"+suffix, "production") })
	for _, tc := range []struct{ name, owner, release, want string }{
		{"explicit empty owner", "", "platform-api" + suffix, "production"},
		{"missing release", "platform-api", "", "production"},
		{"other owner", "platform-api", "platform-web" + suffix, "production"},
		{"wrong SHA", "platform-api", "platform-api-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "production"},
		{"substring", "api", "api" + suffix, "production"},
		{"unsupported", "unknown", "unknown" + suffix, "production"},
		{"arbitrary text", "platform-api", "not a deployment", "production"},
		{"owner case", "PLATFORM-API", "platform-api" + suffix, "PLATFORM-API-" + callerSHA},
		{"release case", "platform-api", "PLATFORM-API" + suffix, "platform-api-" + callerSHA},
		{"SHA case", "platform-api", "platform-api-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB", "platform-api-" + callerSHA},
	} {
		t.Run(tc.name, func(t *testing.T) { check(t, &tc.owner, tc.release, tc.want) })
	}
}
