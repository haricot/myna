# ISC.1 control socket permissions

The existing Myna control listener interprets every accepted connection
as a dictation toggle, even when reading EOF. Do not health-probe it with
a connection, nc, socat or a synthetic --toggle. Haricot Doctor inspects
its listener inode and permissions without connecting.

ISC.0 observed mode 0755 under a private per-user XDG_RUNTIME_DIR.
This does not demonstrate cross-UID accessibility; Linux requires
directory traversal and write permission on the socket for a connect.
Set the pathname to 0600 after binding, without changing global umask.
A chmod failure fails the bind and follows the existing retry policy.
This is a post-bind mode guarantee, not an atomic bind permission scheme.
No change to the control protocol, anchor or ASR.

The fix applies on the next launch of a newly built desktop binary.
Do not restart a working desktop session just to apply this source change.
An optional live chmod of the verified, same-user control socket can
tighten its existing mode without replacing the inode.

Qualification: from client/, run cargo test --locked -p myna-desktop
control_socket_is_private_after_bind, then the existing control tests.
The live installation is not changed by this branch.
