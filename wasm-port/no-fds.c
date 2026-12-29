// The compiler runs with a simulated filesystem. There are no host file
// descriptors. Report failure if generic descriptor teardown is ever called.
int close(int fd) { (void)fd; return -1; }
