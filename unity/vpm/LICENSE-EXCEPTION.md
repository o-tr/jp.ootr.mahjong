# VRChat World Integration Exception 1.0 (VWIE-1.0)

Copyright (c) ootr and the respective contributors.

The Project is licensed under the GNU General Public License, version 3 only
(GPL-3.0-only), the full text of which is in [LICENSE](LICENSE), together with
the following additional permissions and additional terms under section 7 of
that License. Except to the extent expressly permitted below, the GPL applies
without modification.

## 1. Scope of the Project

The "Project" is jp.ootr.mahjong, also distributed as "ootr式雀卓"
(package `jp.ootr.mahjong`), supplied as an integrated, playable mahjong
product, rather than merely a collection of independent development assets.
It comprises its code, models and editable model data, textures, materials,
shaders, animations, sounds, UI, prefabs, scenes, configuration and build
sources, to the extent these are covered by this license. Each such
copyrighted component is also covered by the GPL.

A "Derived Product" is a modified version or other work based on the Project
within the meaning of GPL section 0, including modifications to its integrated
composition. Adding, removing or replacing models, textures, UI or other
components may create a Derived Product even when no program code changes.
Where the result constitutes a single work based on the Project, GPL section
5(c) applies to that work as a whole, including newly added or substituted
components, regardless of packaging, file boundaries or naming. This provision
does not extend the GPL to an aggregate of separate and independent works
under GPL section 5.

A "Reference Version" is a version of the Project designated and distributed
with its corresponding source and this exception by the Project's copyright
holders or their authorized release maintainers. A third-party fork does not
become a Reference Version merely by retaining this exception.

## 2. World Use

"World Use" means incorporating the Project or a Derived Product into a
VRChat world that you create, co-create or manage with authorization, and
building, testing, uploading, operating or making that world available through
VRChat. It includes private, restricted-access and public worlds, and both
commercial and noncommercial operation.

"World Output" means the compiled, serialized or otherwise built content
generated for use as a world through VRChat, including its AssetBundles and
compiled Udon programs. It does not include editable Unity projects,
reusable asset packages, or standalone development assets supplied to others
as such.

## 3. World integration permission

Notwithstanding GPL sections 5 and 6, you may combine the Project or a
Derived Product with other world components and convey the resulting World
Output in the course of World Use without applying the GPL to, or providing
source for, those other components merely because of the combination.

This permission does not exempt the Project, Derived Products, or additions
that form part of their implementation, except as expressly provided below.
It does not impose GPL obligations on independently created works that would
not otherwise be covered by the GPL.

## 4. World customization permission

For World Use, you may customize a Reference Version in the following ways:

- Change placement, position, rotation or scale.
- Modify or replace models, textures, materials, fonts, sounds and other
  visual or presentation assets.
- Change UI layout, styling and decoration.
- Change values intentionally provided as configuration options.
- Perform ordinary compilation, optimization, serialization and other
  transformations necessary to build the world.

These customizations qualify only to the extent they do not change the
functional implementation of the Project. Mere technical accessibility of
a field, method, event or component does not make it an intended configuration
option or grant an exemption for changing its behavior.

Notwithstanding GPL sections 4, 5 and 6, you may convey World Output
containing the Reference Version or such a customized version through
VRChat without licensing that World Output or its Project components under
the GPL or supplying their Corresponding Source, provided that you comply
with section 7 below. This permission applies even where the customization
would otherwise constitute a modification under the GPL.

## 5. Functional modifications

A functional modification changes the implementation of the Project
relative to a Reference Version. Examples include changing program source
or executable code, game rules or scoring, synchronization, behavior,
functional UI wiring, functional shader or animation logic, and fixing bugs,
optimizing implementation or adding or replacing functionality.

Implementing a change outside the original source files (for example in
another component, program, event or prefab) does not by itself qualify it
for the customization permission. The relevant question is whether it is
part of a work based on the Project that changes its functional
implementation. Independent world components that merely interact with the
Project without modifying its implementation remain subject to section 3.

Where you convey World Output containing functional modifications to other
world users, the permission in section 4 does not waive the copyleft
obligation for the modified implementation. You may convey such World Output
through VRChat if you comply with the GPL for the Derived Product, as
modified by the following permissions:

- You need not supply the source of world-specific customizations permitted
  under section 4, or license those customizations under the GPL, if they
  are not necessary to reconstruct, build and modify the functional
  implementation. The supplied source must permit the modified implementation
  to be reconstructed and built, using suitable replacement presentation
  assets if necessary.
- You may supply the Corresponding Source for the Derived Product under
  GPL-3.0-only by giving recipients reasonably accessible network access to
  the complete corresponding version at no additional charge. You may
  reference an existing source distribution if it actually contains the
  required source and remains accessible to recipients. You remain responsible
  for its availability. Keep the source available while conveying that
  version; this permission does not limit longer obligations arising under
  other GPL source-delivery methods you use.
- You may convey the World Output itself without applying the GPL to the
  exempt world components, or including the full GPL and source notices
  inside every binary, provided that you comply with section 7 below and
  supply the GPL and applicable notices with the Corresponding Source.

This does not require a public upstream pull request or worldwide publication
of privately shared modifications. No source is required for private
modifications not conveyed to others; a private upload used only by its
creator is permitted under section 6.

## 6. VRChat platform permission

For World Use complying with sections 3–5 and 7, the copyright holders
grant you additional permission to upload World Output and grant VRChat and
its users the rights required by sections 8.2 and 8.3 of the VRChat Terms of
Service effective November 10, 2026
(https://hello.vrchat.com/legal), solely with respect to the covered works
included in that World Output.

Notwithstanding GPL sections 2, 4, 5, 6 and 10 and the additional terms
below, VRChat, its authorized sublicensees and its users may exercise the
rights so granted without GPL source-delivery, licensing or attribution
obligations to the extent required by those provisions of the Terms,
including the representations concerning third-party attribution in
section 8.4. The permissions encompass hosting, reproduction, distribution,
display, authorized modification and sublicensing as provided in those Terms.
The World Use conditions remain applicable to the world creator, who is not
excused from sections 5 or 7 by this permission.

This section does not independently grant world visitors permission to extract
or redistribute reusable development assets, nor does it diminish their
existing rights under the GPL for copies obtained under that license. It
does not extend to future changes in VRChat's Terms without further permission.
Rights validly granted to VRChat under this section are not retroactively
revoked merely because the uploader later fails to comply with this exception.
The copyright holders grant permissions only for rights they control; you
must obtain all necessary permissions for other contributions and materials.

## 7. Notices for World Use

When relying on this exception to make a world available to others, preserve
the Project's copyright and reasonable author attribution notices, license
information and original distribution reference in a form reasonably
accessible to ordinary world users.

Keeping the Project's built-in rights notice accessible, or placing the
rights-notice prefab supplied with the Project in an accessible location,
are acceptable means of satisfying this requirement if the requisite
information is present. Other reasonable methods, such as a shared credits
display, a menu or the world's description, are equally permitted. No
particular prefab, logo, design, position or persistent on-screen display
is required.

If a modified version is used, also identify it as modified, identify its
author or distributor, and identify the distribution source of that version
when one exists. World-specific changes that are not separately distributed
as development assets need not have a separate distribution reference.
Where section 5 requires Corresponding Source, include a means of obtaining
the corresponding version.

## 8. Distribution as development assets

No World Use permission applies to conveying the Project or a Derived Product
as reusable development assets, including UnityPackages, VPM packages,
prefabs, editable Unity projects, individual Project components or binaries
distributed for reuse outside the World Output.

Such conveyance, whether paid or unpaid, is governed by the ordinary GPL,
including the whole-work rule in GPL section 5(c). Where a replacement model
or other new component forms part of a single Derived Product based on the
Project, distributing that Derived Product requires licensing the whole work
under the GPL, including that component, even if the program code is
unchanged. No further restrictions on recipients' GPL rights may be imposed.

Neither this provision nor any other provision prohibits charging for copies
or independently distributing separate and independent works.

## 9. Corresponding Source

GPL sections 1 and 6 govern Corresponding Source for covered works. Source
is not limited to programming languages: it is the preferred form for
modifying the work, including, as applicable, TypeScript, editable model files,
layered artwork, material/shader and animation data, prefabs, configuration
and scripts needed to generate, install, run and modify the work. An exported
mesh, compiled Udon program or flattened image alone is insufficient when a
different editable form is the preferred form for modification.

The exceptions in sections 3–5 apply only to World Use as expressly stated.

## 10. Additional terms concerning attribution and origin

Under GPL section 7(b), (c), (d) and (e), the copyright holders require that
reasonable specified copyright, author attribution and legal notices be
preserved in the covered material or in its Appropriate Legal Notices;
that the origin of the covered material not be misrepresented; and that
modified versions be marked in reasonable ways as different from the
original. The names of authors and licensors may not be used for publicity
in a way that falsely implies endorsement, sponsorship or official status.
No trademark rights are granted by this license. Accurate attribution and
identification of a fork or its upstream origin are not prohibited.

These additional terms apply to the extent permitted by GPL section 7;
they do not require use of a specified credits prefab for ordinary GPL
conveyance.

## 11. Third-party material and removal

Third-party material with a separate license, including external
dependencies, separately licensed SDKs, fonts and assets, retains its own
license. This exception applies only to material for which its copyright
holders have granted the relevant additional permissions. A contributor
cannot grant permissions on behalf of unrelated copyright holders.

You may remove additional permissions in accordance with GPL section 7.
Loss of the customization permission does not remove the world integration
or platform permissions if their respective conditions are met. Nothing
here restricts the rights granted independently by the GPL, and no term
shall be construed as a further restriction prohibited by the GPL.
