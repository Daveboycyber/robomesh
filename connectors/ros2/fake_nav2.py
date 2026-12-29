"""
Stands in for Nav2, to try ROS_MODE=nav2 without a robot or Gazebo. A real ROS 2 node: it serves
the NavigateToPose action at /navigate_to_pose, drives a point robot toward each goal at 0.5 m/s,
sends Nav2's feedback, and publishes /odom. Goals outside the 20 x 20 m map are aborted, as Nav2
aborts goals it cannot plan to.

Inside the robomesh-ros2-sim container (which has nav2_msgs):
    python3 /connectors/fake_nav2.py
"""
import math
import time

import rclpy  # pyright: ignore[reportMissingImports]
from nav2_msgs.action import NavigateToPose  # pyright: ignore[reportMissingImports]
from nav_msgs.msg import Odometry  # pyright: ignore[reportMissingImports]
from rclpy.action import ActionServer, GoalResponse  # pyright: ignore[reportMissingImports]
from rclpy.executors import MultiThreadedExecutor  # pyright: ignore[reportMissingImports]
from rclpy.node import Node  # pyright: ignore[reportMissingImports]

SPEED = 0.5  # m/s
SIZE = 20.0


class FakeNav2(Node):
    def __init__(self):
        super().__init__("fake_nav2")
        self.x, self.y, self.yaw = 0.0, 0.0, 0.0
        self.odom = self.create_publisher(Odometry, "/odom", 10)
        self.create_timer(0.1, self.publish_odom)
        ActionServer(self, NavigateToPose, "/navigate_to_pose", execute_callback=self.navigate, goal_callback=lambda _: GoalResponse.ACCEPT)
        self.get_logger().info("fake Nav2 ready: /navigate_to_pose, /odom")

    def publish_odom(self):
        msg = Odometry()
        msg.header.frame_id = "odom"
        msg.header.stamp = self.get_clock().now().to_msg()
        msg.pose.pose.position.x, msg.pose.pose.position.y = self.x, self.y
        msg.pose.pose.orientation.z, msg.pose.pose.orientation.w = math.sin(self.yaw / 2), math.cos(self.yaw / 2)
        self.odom.publish(msg)

    def navigate(self, goal_handle):
        target = goal_handle.request.pose.pose.position
        result = NavigateToPose.Result()
        if not (abs(target.x) <= SIZE / 2 and abs(target.y) <= SIZE / 2):
            self.get_logger().warn(f"no path to ({target.x}, {target.y})")
            result.error_msg = "Goal is outside the map"
            goal_handle.abort()
            return result
        start = time.time()
        while True:
            if goal_handle.is_cancel_requested:
                result.error_msg = "Goal was canceled"
                goal_handle.canceled()
                return result
            dx, dy = target.x - self.x, target.y - self.y
            dist = math.hypot(dx, dy)
            if dist < 0.05:
                break
            step = min(dist, SPEED * 0.1)
            self.yaw = math.atan2(dy, dx)
            self.x += step * dx / dist
            self.y += step * dy / dist
            feedback = NavigateToPose.Feedback()
            feedback.current_pose.pose.position.x, feedback.current_pose.pose.position.y = self.x, self.y
            feedback.distance_remaining = float(dist)
            feedback.navigation_time.sec = int(time.time() - start)
            goal_handle.publish_feedback(feedback)
            time.sleep(0.1)
        result.error_msg = "Goal reached"
        goal_handle.succeed()
        return result


def main():
    rclpy.init()
    node = FakeNav2()
    executor = MultiThreadedExecutor()
    executor.add_node(node)
    executor.spin()


if __name__ == "__main__":
    main()
