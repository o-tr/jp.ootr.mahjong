# Contributing / コントリビュート

## Contribution license

By submitting a contribution intended for inclusion in ootr式雀卓, you agree
to license your contribution under GPL-3.0-only with the VRChat World
Integration Exception 1.0 and additional terms in
[LICENSE-EXCEPTION.md](LICENSE-EXCEPTION.md). You retain your copyright.
You confirm that you have the necessary rights and authority to grant those
permissions. Contributions under a different license must be explicitly
identified and agreed upon before inclusion.

Do not submit third-party code, artwork, models, textures, fonts, audio or
other assets unless you have verified their license and authority for the
intended integration and distribution. Preserve their notices and update
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) where appropriate. Provide
the preferred editable source for covered assets as well as any exported
files needed for distribution. A GPL-only contribution without the VRChat
exception is not sufficient for a release relying on that exception.

## Contributor License Agreement (CLA)

In addition to the DCO below, each contributor must explicitly accept the
[ootr式雀卓 CLA v1.0](CLA.md) before their contribution is merged. The CLA
preserves your copyright while granting the Project Steward non-exclusive
relicensing rights, including future license and exception changes and
commercial or proprietary licensing. Previously granted recipient rights
remain intact.

For each pull request, add the following statement to its description or
an authenticated comment:

```text
I have read and agree to the ootr式雀卓 CLA v1.0 for my contributions to this pull request.
```

Each contributor or authorized rights holder must accept for their own
material. Other documented written authorizations may be accepted by the
Project Steward as described in the CLA. The maintainers must verify and
retain the acceptance, Agreement version and covered contribution references
before merging. A DCO sign-off, commit signature, or another contributor's
PR checkbox does not by itself establish CLA acceptance.

The CLA applies to contributions intended for inclusion in the official
Project, not to ordinary use or independent forks exercising GPL rights.
It does not automatically cover earlier contributions.

## Developer Certificate of Origin (DCO)

Each commit submitted after adoption of this policy must be signed off under
the [Developer Certificate of Origin, version 1.1](https://developercertificate.org/).
A sign-off certifies the contributor's right to submit the contribution.
For this project, signing off also confirms agreement to the contribution
license above, including the VRChat World Integration Exception and its
additional terms, to the extent the contributor has the authority to grant
them. The DCO does not itself replace the contribution license, transfer
copyright, or supply permissions that a contributor does not control.
A sign-off alone does not grant the separate CLA relicensing rights.

Use your own name and email address when signing off:

```sh
git commit -s -m "Describe the change"
```

Git adds a trailer in the following format:

```text
Signed-off-by: Your Name <your email address>
```

If you forgot to sign off your most recent commit, use
`git commit --amend --signoff` after confirming you can make the certification.
Do not add a sign-off on behalf of another person without their authorization.
For forwarded or co-authored contributions, preserve existing sign-offs and
ensure that each contributor has personally certified their contribution.
A human submitting AI-assisted or automated changes is responsible for
reviewing the changes, verifying the necessary rights and signing off on
the contribution. Do not treat an automated sign-off as a substitute for
that certification.

Maintainers must verify the required sign-offs before merging and preserve
them when rewriting or squashing commits. This requirement applies to code,
documentation, models, artwork and other contributed material, including
maintainer contributions. A DCO sign-off is not a cryptographic commit
signature; GPG or SSH commit signing alone does not satisfy this requirement.

Sign-offs, including the name and email address, may be retained and
redistributed as described in the DCO, even if a public release does not
include the development history.

## 日本語での概要

本プロジェクトに取り込むことを意図して提供するコントリビューションは、
著作権を保持したまま GPLv3 only と追加許諾・追加条件の下で提供してください。
第三者の著作物は個別の権利を確認し、編集用ソースと必要な権利表示を同梱してください。

本方針の採用後に提出する各コミットには、
[DCO v1.1](https://developercertificate.org/) に基づく
`Signed-off-by` が必要です。`git commit -s` で付与できます。
Sign-off は、提出する変更について必要な権限を有すること、および
上記の GPLv3 only と VRChat 向け追加許諾・追加条件に同意することの証明です。
第三者の著作物について権限がない場合は、Sign-off によって許諾を付与することはできません。
AI 等を用いた変更についても、提出者本人が内容・権利関係を確認して Sign-off してください。
マージ時は Sign-off を確認し、squash 等でも保持してください。

また、DCO とは別に [CLA v1.0](CLA.md) への明示的な同意が必要です。
著作権は譲渡せず、プロジェクトの権利者に将来の再ライセンス・追加許諾変更
（商用・プロプライエタリを含む）の権限を付与します。
PR 本文または本人のコメントに上記の同意文を記載してください。
メンテナーは CLA の版、同意記録、対象の変更をマージ前に確認・保存します。
同意記録は、公開された履歴とは別に保持してください。
